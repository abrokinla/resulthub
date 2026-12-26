import json
from datetime import timedelta
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from academics.models import ClassGroup, ClassSubject, Student, Subject
from academics.services import create_student
from accounts.models import User
from attendance.models import AttendanceRecord
from attendance.views import recent_weekday
from assessment.models import Score
from core.utils import normalize_phone
from finance.models import Discount, Expense, FeeItem, Payment, StudentFeeCharge
from questionbank.models import CurriculumWeek, Question
from schools.models import DEFAULT_RATING_SCALE, School, SchoolConfig, Term


QA_SLUG = 'qa-demo-academy'
QA_CODE = 'QADEMO'
QA_SCHOOL_NAME = 'QA Demo Academy'
QA_ADMIN_EMAIL = 'qa.admin@resulthub.test'

QA_ACCOUNTS = {
    'admin': {
        'name': 'QA Admin',
        'email': QA_ADMIN_EMAIL,
        'phone': '08039990001',
        'password': 'QaAdmin123!',
        'role': 'ADMIN',
    },
    'primary_teacher': {
        'name': 'Ada Primary',
        'email': 'qa.primary@resulthub.test',
        'phone': '08039990002',
        'password': 'QaPrimary123!',
        'role': 'TEACHER',
    },
    'maths_teacher': {
        'name': 'Tunde Mathematics',
        'email': 'qa.maths@resulthub.test',
        'phone': '08039990003',
        'password': 'QaMaths123!',
        'role': 'TEACHER',
    },
    'english_teacher': {
        'name': 'Bisi English',
        'email': 'qa.english@resulthub.test',
        'phone': '08039990004',
        'password': 'QaEnglish123!',
        'role': 'TEACHER',
    },
    'finance_staff': {
        'name': 'Bisi Bursar',
        'email': 'qa.bursar@resulthub.test',
        'phone': '08039990005',
        'password': 'QaBursar123!',
        'role': 'STAFF',
        'permissions': ['finance'],
    },
}
QA_STUDENT_PASSWORD = 'QaStudent123!'


def create_user(school, data):
    user = User(
        school=school,
        name=data['name'],
        email=data.get('email'),
        phone=normalize_phone(data['phone']),
        role=data['role'],
        permissions=data.get('permissions', []),
    )
    user.set_password(data['password'])
    user.save()
    return user


class Command(BaseCommand):
    help = (
        'Seed a persistent QA school on the development database. '
        'Use --reset to recreate only the QA school with fresh baseline data.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--reset',
            action='store_true',
            help='Delete and recreate only the QA school before seeding.',
        )
        parser.add_argument(
            '--json',
            action='store_true',
            help='Print the seeded QA credentials and IDs as JSON.',
        )
        parser.add_argument(
            '--output',
            help='Also write the JSON summary to this file path.',
        )

    def handle(self, *args, **options):
        existing = School.objects.filter(slug=QA_SLUG).first()
        if existing and not options['reset']:
            summary = self._existing_summary(existing)
            self._emit_summary(options, summary, existing=True)
            return
        self._check_conflicts(existing)

        with transaction.atomic():
            if existing:
                existing.delete()
            summary = self._seed()

        self._emit_summary(options, summary, existing=False)

    def _emit_summary(self, options, summary, existing):
        if options.get('output'):
            output_path = Path(options['output']).expanduser()
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_text(json.dumps(summary, indent=2) + '\n')
            output_path.chmod(0o600)

        if options.get('json'):
            self.stdout.write(json.dumps(summary, indent=2))
        else:
            self._write_human_summary(summary, existing=existing)

    def _existing_summary(self, school):
        term = (
            Term.objects.filter(school=school, is_current=True).first()
            or Term.objects.filter(school=school).order_by('-start_date').first()
        )
        if not term:
            raise CommandError(
                f'{school.name} exists but has no term. Pass --reset to recreate the QA fixture.'
            )
        users = {}
        for key, data in QA_ACCOUNTS.items():
            user = User.objects.filter(school=school, email=data['email']).first() if data.get('email') else None
            if not user:
                user = User.objects.filter(
                    school=school, phone=normalize_phone(data['phone'])
                ).first()
            if not user:
                raise CommandError(
                    f'QA fixture is incomplete: missing {key} account. Pass --reset to recreate.'
                )
            users[key] = user

        classes = {}
        for key, name in {'primary': 'Primary 4A', 'jss': 'JSS 1A'}.items():
            class_group = (
                ClassGroup.objects.filter(school=school, name=name)
                .select_related('class_teacher')
                .first()
            )
            if not class_group:
                raise CommandError(
                    f'QA fixture is incomplete: missing class {name}. Pass --reset to recreate.'
                )
            classes[key] = class_group

        subjects = {}
        for key, name in {'maths': 'Mathematics', 'english': 'English Language'}.items():
            subject = Subject.objects.filter(school=school, name=name).first()
            if not subject:
                raise CommandError(
                    f'QA fixture is incomplete: missing subject {name}. Pass --reset to recreate.'
                )
            subjects[key] = subject

        offerings = {}
        for key, class_key, subject_key in [
            ('primary_maths', 'primary', 'maths'),
            ('primary_english', 'primary', 'english'),
            ('jss_maths', 'jss', 'maths'),
            ('jss_english', 'jss', 'english'),
        ]:
            offering = (
                ClassSubject.objects.filter(
                    class_group=classes[class_key], subject=subjects[subject_key]
                )
                .select_related('teacher')
                .first()
            )
            if not offering:
                raise CommandError(
                    f'QA fixture is incomplete: missing '
                    f'{classes[class_key].name} {subjects[subject_key].name} offering. '
                    'Pass --reset to recreate.'
                )
            offerings[key] = offering

        students = list(
            Student.objects.filter(school=school)
            .select_related('class_group')
            .order_by('reg_number')
        )
        weeks = list(
            CurriculumWeek.objects.filter(
                class_subject__in=list(offerings.values())
            )
        )
        week_one = CurriculumWeek.objects.filter(
            term=term, class_subject=offerings['jss_maths'], week_number=1
        ).first()
        attendance_date = (
            AttendanceRecord.objects.filter(
                school=school, student__class_group=classes['primary']
            )
            .order_by('-date')
            .values_list('date', flat=True)
            .first()
        )
        admin_data = QA_ACCOUNTS['admin']
        meta = term.meta
        return {
            'school': {
                'id': str(school.id),
                'name': school.name,
                'slug': school.slug,
                'code': school.code,
            },
            'term': {
                'id': str(term.id),
                'name': term.name,
                'academic_year': term.academic_year,
                'start_date': term.start_date.isoformat(),
                'end_date': term.end_date.isoformat(),
                'total_weeks': meta['total_weeks'],
                'mid_term_date': meta['mid_term_date'],
                'mid_term_week': meta['mid_term_week'],
            },
            'accounts': {
                'admin': {
                    'name': users['admin'].name,
                    'email': users['admin'].email,
                    'phone': users['admin'].phone,
                    'password': admin_data['password'],
                    'role': 'ADMIN',
                },
                'primary_teacher': {
                    'name': users['primary_teacher'].name,
                    'email': users['primary_teacher'].email,
                    'phone': users['primary_teacher'].phone,
                    'password': QA_ACCOUNTS['primary_teacher']['password'],
                    'role': 'TEACHER',
                    'class_teacher_of': classes['primary'].name,
                },
                'maths_teacher': {
                    'name': users['maths_teacher'].name,
                    'email': users['maths_teacher'].email,
                    'phone': users['maths_teacher'].phone,
                    'password': QA_ACCOUNTS['maths_teacher']['password'],
                    'role': 'TEACHER',
                    'subject_teacher_of': f"{classes['jss'].name} {subjects['maths'].name}",
                },
                'english_teacher': {
                    'name': users['english_teacher'].name,
                    'email': users['english_teacher'].email,
                    'phone': users['english_teacher'].phone,
                    'password': QA_ACCOUNTS['english_teacher']['password'],
                    'role': 'TEACHER',
                    'class_teacher_of': classes['jss'].name,
                    'subject_teacher_of': f"{classes['jss'].name} {subjects['english'].name}",
                },
                'finance_staff': {
                    'name': users['finance_staff'].name,
                    'email': users['finance_staff'].email,
                    'phone': users['finance_staff'].phone,
                    'password': QA_ACCOUNTS['finance_staff']['password'],
                    'role': 'STAFF',
                    'permissions': ['finance'],
                },
                'students': [
                    {
                        'name': student.full_name,
                        'reg_number': student.reg_number,
                        'password': QA_STUDENT_PASSWORD,
                        'class': student.class_group.name,
                        'parent_phone': student.parent_phone,
                    }
                    for student in students
                ],
            },
            'classes': [
                {
                    'id': str(classes[key].id),
                    'name': classes[key].name,
                    'section': classes[key].section,
                    'class_teacher': (
                        classes[key].class_teacher.name
                        if classes[key].class_teacher
                        else None
                    ),
                }
                for key in ('primary', 'jss')
            ],
            'offerings': {
                key: {
                    'id': str(offering.id),
                    'class': offering.class_group.name,
                    'subject': offering.subject.name,
                    'teacher': offering.teacher.name if offering.teacher else None,
                }
                for key, offering in offerings.items()
            },
            'fixture': {
                'attendance_date': attendance_date.isoformat() if attendance_date else None,
                'curriculum_weeks': len(weeks),
                'week_1_covered': bool(week_one and week_one.is_covered),
                'questions': Question.objects.filter(curriculum_week__in=weeks).count(),
                'seeded_scores': Score.objects.filter(student__school=school).count(),
                'fee_items': FeeItem.objects.filter(school=school, term=term).count(),
                'optional_charges': StudentFeeCharge.objects.filter(school=school, term=term).count(),
                'discounts': Discount.objects.filter(school=school, term=term).count(),
                'payments': Payment.objects.filter(school=school, term=term).count(),
                'expenses': Expense.objects.filter(school=school, term=term).count(),
            },
        }

    def _check_conflicts(self, existing):
        emails = [a['email'] for a in QA_ACCOUNTS.values() if a.get('email')]
        phones = [normalize_phone(a['phone']) for a in QA_ACCOUNTS.values()]
        qs = User.objects.filter(email__in=emails) | User.objects.filter(phone__in=phones)
        if existing:
            qs = qs.exclude(school=existing)
        conflict = qs.first()
        if conflict:
            raise CommandError(
                f'QA account conflict: {conflict.name} ({conflict.email or conflict.phone}) '
                'exists outside the QA school.'
            )
        if School.objects.filter(code=QA_CODE).exclude(slug=QA_SLUG).exists():
            raise CommandError(f'School code {QA_CODE} is already in use outside the QA school.')

    def _seed(self):
        today = timezone.localdate()
        term_start = today - timedelta(days=today.weekday())
        term_end = term_start + timedelta(days=83)
        academic_year = (
            f'{term_start.year}/{term_start.year + 1}'
            if term_start.month >= 8
            else f'{term_start.year - 1}/{term_start.year}'
        )

        admin_data = QA_ACCOUNTS['admin']
        school = School.objects.create(
            name=QA_SCHOOL_NAME,
            slug=QA_SLUG,
            code=QA_CODE,
            email=admin_data['email'],
            phone=normalize_phone(admin_data['phone']),
            address='1 QA Test Road, Lagos',
        )
        SchoolConfig.objects.create(
            school=school,
            rating_scale=DEFAULT_RATING_SCALE,
        )
        term = Term.objects.create(
            school=school,
            name='FIRST',
            academic_year=academic_year,
            start_date=term_start,
            end_date=term_end,
            is_current=True,
        )

        users = {
            key: create_user(school, data)
            for key, data in QA_ACCOUNTS.items()
        }

        classes = {
            'primary': ClassGroup.objects.create(
                school=school,
                name='Primary 4A',
                section='PRIMARY',
                order=1,
                class_teacher=users['primary_teacher'],
            ),
            'jss': ClassGroup.objects.create(
                school=school,
                name='JSS 1A',
                section='JUNIOR_SECONDARY',
                order=2,
                class_teacher=users['english_teacher'],
            ),
        }
        subjects = {
            'maths': Subject.objects.create(school=school, name='Mathematics', code='MTH'),
            'english': Subject.objects.create(school=school, name='English Language', code='ENG'),
        }
        offerings = {
            'primary_maths': ClassSubject.objects.create(
                class_group=classes['primary'],
                subject=subjects['maths'],
                teacher=users['primary_teacher'],
            ),
            'primary_english': ClassSubject.objects.create(
                class_group=classes['primary'],
                subject=subjects['english'],
                teacher=users['primary_teacher'],
            ),
            'jss_maths': ClassSubject.objects.create(
                class_group=classes['jss'],
                subject=subjects['maths'],
                teacher=users['maths_teacher'],
            ),
            'jss_english': ClassSubject.objects.create(
                class_group=classes['jss'],
                subject=subjects['english'],
                teacher=users['english_teacher'],
            ),
        }

        student_specs = [
            ('primary', 'Chidi', 'Primary', '08031000001', 'Mr Primary'),
            ('primary', 'Ngozi', 'Primary', '08031000002', 'Mrs Primary'),
            ('jss', 'Emeka', 'Secondary', '08031000003', 'Mr Secondary'),
            ('jss', 'Fatima', 'Secondary', '08031000004', 'Mrs Secondary'),
        ]
        students = []
        for class_key, first_name, last_name, parent_phone, parent_name in student_specs:
            student, _ = create_student(
                school,
                classes[class_key],
                {
                    'first_name': first_name,
                    'last_name': last_name,
                    'parent_phone': normalize_phone(parent_phone),
                    'parent_name': parent_name,
                },
                password=QA_STUDENT_PASSWORD,
            )
            students.append(student)
        primary_students = [s for s in students if s.class_group_id == classes['primary'].id]
        jss_students = [s for s in students if s.class_group_id == classes['jss'].id]

        # Leave JSS unmarked for today so the attendance reminder is visible.
        attendance_date = recent_weekday(today)
        for index, student in enumerate(primary_students):
            AttendanceRecord.objects.create(
                school=school,
                student=student,
                date=attendance_date,
                status='PRESENT' if index == 0 else 'ABSENT',
                marked_by=users['primary_teacher'],
            )

        # Curriculum planner for JSS 1A Mathematics: 12 weeks, weeks 1-2 topic ideas, week 1 covered.
        weeks = [
            CurriculumWeek.objects.create(
                term=term,
                class_subject=offerings['jss_maths'],
                week_number=number,
                topic=topic,
                is_covered=(number == 1),
                covered_at=timezone.now() if number == 1 else None,
                covered_by=users['maths_teacher'] if number == 1 else None,
            )
            for number, topic in [
                (1, 'Number Bases'),
                (2, 'Indices and Logarithms'),
                (3, 'Linear Equations'),
                (4, 'Fractions and Decimals'),
                (5, 'Geometry: Angles'),
                (6, 'Mid-term Revision'),
                (7, 'Ratio and Proportion'),
                (8, 'Percentages'),
                (9, 'Statistics: Mean, Median, Mode'),
                (10, 'Simple Interest'),
                (11, 'Algebraic Expressions'),
                (12, 'End of Term Revision'),
            ]
        ]

        questions_data = [
            (
                'What is 5 in base 2?',
                ['101', '110', '111', '100'],
                0,
                None,
            ),
            (
                'Convert 1011₂ to base 10.',
                ['9', '11', '13', '15'],
                1,
                None,
            ),
            (
                'Evaluate 2³ × 2².',
                ['16', '32', '64', '128'],
                1,
                None,
            ),
            (
                'Solve log₁₀ 100.',
                ['1', '2', '10', '100'],
                1,
                'https://res.cloudinary.com/demo/image/upload/sample.jpg',
            ),
        ]
        questions = [
            Question.objects.create(
                curriculum_week=weeks[0],
                question_text=text,
                options=options,
                correct_index=correct,
                image_url=image_url,
                created_by=users['maths_teacher'],
            )
            for text, options, correct, image_url in questions_data
        ]

        # Seed scores for Mathematics only; English is left blank for score-entry QA.
        score_specs = [
            (jss_students[0], offerings['jss_maths'], 14, 13, 43, users['maths_teacher']),
            (jss_students[1], offerings['jss_maths'], 10, 12, 35, users['maths_teacher']),
            (primary_students[0], offerings['primary_maths'], 15, 16, 42, users['primary_teacher']),
            (primary_students[1], offerings['primary_maths'], 12, 14, 35, users['primary_teacher']),
        ]
        for student, offering, ca1, ca2, exam, teacher in score_specs:
            Score.objects.create(
                student=student,
                class_subject=offering,
                term=term,
                ca1=ca1,
                ca2=ca2,
                exam=exam,
                updated_by=teacher,
            )

        finance_summary = self._seed_finance(
            school=school,
            term=term,
            classes=classes,
            students=students,
            primary_students=primary_students,
            jss_students=jss_students,
            admin=users['admin'],
            today=today,
        )

        summary = {
            'school': {
                'id': str(school.id),
                'name': school.name,
                'slug': school.slug,
                'code': school.code,
            },
            'term': {
                'id': str(term.id),
                'name': term.name,
                'academic_year': term.academic_year,
                'start_date': term.start_date.isoformat(),
                'end_date': term.end_date.isoformat(),
                'total_weeks': term.meta['total_weeks'],
                'mid_term_date': term.meta['mid_term_date'],
                'mid_term_week': term.meta['mid_term_week'],
            },
            'accounts': {
                'admin': {
                    'name': users['admin'].name,
                    'email': users['admin'].email,
                    'phone': users['admin'].phone,
                    'password': admin_data['password'],
                    'role': 'ADMIN',
                },
                'primary_teacher': {
                    'name': users['primary_teacher'].name,
                    'email': users['primary_teacher'].email,
                    'phone': users['primary_teacher'].phone,
                    'password': QA_ACCOUNTS['primary_teacher']['password'],
                    'role': 'TEACHER',
                    'class_teacher_of': 'Primary 4A',
                },
                'maths_teacher': {
                    'name': users['maths_teacher'].name,
                    'email': users['maths_teacher'].email,
                    'phone': users['maths_teacher'].phone,
                    'password': QA_ACCOUNTS['maths_teacher']['password'],
                    'role': 'TEACHER',
                    'subject_teacher_of': 'JSS 1A Mathematics',
                },
                'english_teacher': {
                    'name': users['english_teacher'].name,
                    'email': users['english_teacher'].email,
                    'phone': users['english_teacher'].phone,
                    'password': QA_ACCOUNTS['english_teacher']['password'],
                    'role': 'TEACHER',
                    'class_teacher_of': 'JSS 1A',
                    'subject_teacher_of': 'JSS 1A English Language',
                },
                'finance_staff': {
                    'name': users['finance_staff'].name,
                    'email': users['finance_staff'].email,
                    'phone': users['finance_staff'].phone,
                    'password': QA_ACCOUNTS['finance_staff']['password'],
                    'role': 'STAFF',
                    'permissions': ['finance'],
                },
                'students': [
                    {
                        'name': student.full_name,
                        'reg_number': student.reg_number,
                        'password': QA_STUDENT_PASSWORD,
                        'class': student.class_group.name,
                        'parent_phone': student.parent_phone,
                    }
                    for student in students
                ],
            },
            'classes': [
                {
                    'id': str(classes['primary'].id),
                    'name': classes['primary'].name,
                    'section': classes['primary'].section,
                    'class_teacher': users['primary_teacher'].name,
                },
                {
                    'id': str(classes['jss'].id),
                    'name': classes['jss'].name,
                    'section': classes['jss'].section,
                    'class_teacher': users['english_teacher'].name,
                },
            ],
            'offerings': {
                key: {
                    'id': str(offering.id),
                    'class': offering.class_group.name,
                    'subject': offering.subject.name,
                    'teacher': offering.teacher.name if offering.teacher else None,
                }
                for key, offering in offerings.items()
            },
            'fixture': {
                'attendance_date': attendance_date.isoformat(),
                'curriculum_weeks': len(weeks),
                'week_1_covered': True,
                'questions': len(questions),
                'seeded_scores': len(score_specs),
                **finance_summary,
            },
        }
        return summary

    def _seed_finance(
        self,
        school,
        term,
        classes,
        students,
        primary_students,
        jss_students,
        admin,
        today,
    ):
        FeeItem.objects.create(
            school=school,
            term=term,
            class_group=classes['jss'],
            kind='TUITION',
            scope='CLASS',
            name='JSS 1A Tuition',
            amount=50000,
        )
        FeeItem.objects.create(
            school=school,
            term=term,
            class_group=classes['primary'],
            kind='TUITION',
            scope='CLASS',
            name='Primary 4A Tuition',
            amount=40000,
        )
        FeeItem.objects.create(
            school=school,
            term=term,
            student=jss_students[0],
            kind='ADDITIONAL',
            scope='STUDENT',
            name='Excursion',
            amount=5000,
        )
        FeeItem.objects.create(
            school=school,
            term=term,
            kind='ADDITIONAL',
            scope='ALL',
            name='ICT & Maintenance Levy',
            amount=5000,
        )
        FeeItem.objects.create(
            school=school,
            term=term,
            kind='ADDITIONAL',
            scope='ALL',
            is_optional=True,
            name='School Uniform',
            amount=12000,
        )
        Discount.objects.create(
            school=school,
            term=term,
            student=primary_students[0],
            name='Sibling Discount',
            amount=10000,
            recorded_by=admin,
        )
        jss_payment = Payment.objects.create(
            school=school,
            term=term,
            student=jss_students[0],
            amount=30000,
            method='CASH',
            reference='RCPT-QA-001',
            notes='QA seeded payment',
            paid_on=today,
            recorded_by=admin,
        )
        Payment.objects.create(
            school=school,
            term=term,
            student=primary_students[0],
            amount=25000,
            method='BANK_TRANSFER',
            reference='TRF-QA-002',
            notes='QA seeded part payment',
            paid_on=today,
            recorded_by=admin,
        )
        uniform_fee = FeeItem.objects.get(
            school=school, term=term, name='School Uniform', is_optional=True,
        )
        StudentFeeCharge.objects.create(
            school=school,
            term=term,
            student=jss_students[0],
            fee_item=uniform_fee,
            amount=uniform_fee.amount,
            payment=jss_payment,
            created_by=admin,
        )
        Expense.objects.create(
            school=school,
            term=term,
            category='Utilities',
            description='Diesel for generator',
            amount=12000,
            spent_on=today,
            recorded_by=admin,
        )
        Expense.objects.create(
            school=school,
            term=term,
            category='Academics',
            description='Exam printing',
            amount=5000,
            spent_on=today,
            recorded_by=admin,
        )
        return {
            'fee_items': 5,
            'optional_charges': 1,
            'discounts': 1,
            'payments': 2,
            'expenses': 2,
        }

    def _write_human_summary(self, summary, existing=False):
        if existing:
            self.stdout.write(self.style.WARNING(
                f"{summary['school']['name']} already exists ({summary['school']['id']}); "
                'no changes made. Pass --reset to recreate baseline data.'
            ))
        else:
            self.stdout.write(self.style.SUCCESS(
                f"Seeded {summary['school']['name']} ({summary['school']['id']})"
            ))
        self.stdout.write(
            f"Term: {summary['term']['name']} {summary['term']['academic_year']} "
            f"({summary['term']['start_date']} to {summary['term']['end_date']}), "
            f"{summary['term']['total_weeks']} weeks, "
            f"mid-term {summary['term']['mid_term_date']} (Week {summary['term']['mid_term_week']})"
        )
        for key, account in summary['accounts'].items():
            if key == 'students':
                for student in account:
                    self.stdout.write(
                        f"Student {student['name']} ({student['class']}): "
                        f"{student['reg_number']} / {student['password']}"
                    )
            else:
                login = account.get('email') or account.get('phone')
                self.stdout.write(
                    f"{account['role']} {account['name']}: {login} / {account['password']}"
                )
