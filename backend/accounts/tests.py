from datetime import date, timedelta
from io import StringIO
import json

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

import accounts.management.commands.seed_qa as seed_qa_command
from academics.models import ClassGroup, ClassSubject, Student, Subject
from accounts.models import User
from questionbank.models import CurriculumWeek, Question
from schools.models import School, Term


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class MVPFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def register_school(self, name='Bright Future Academy', email='admin@bright.test', phone='08030000001'):
        start = date.today()
        end = start + timedelta(days=83)
        response = self.client.post('/api/v1/auth/register/', {
            'school_name': name,
            'school_address': '1 School Road',
            'admin_name': 'Ada Admin',
            'email': email,
            'phone': phone,
            'password': 'secret123',
            'term_name': 'FIRST',
            'term_academic_year': '2026/2027',
            'term_start_date': start.isoformat(),
            'term_end_date': end.isoformat(),
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def test_full_school_flow(self):
        reg = self.register_school()
        admin_token = reg['access']
        admin = reg['user']
        term = reg['term']
        self.assertEqual(admin['role'], 'ADMIN')
        self.assertEqual(term['total_weeks'], 12)
        self.assertLessEqual(term['mid_term_week'], term['total_weeks'])
        self.assertTrue(term['mid_term_date'])
        self.auth(admin_token)

        # Teacher account with phone login
        res = self.client.post('/api/v1/users/', {
            'name': 'Tunde Teacher',
            'email': 'tunde@bright.test',
            'phone': '08030000002',
            'role': 'TEACHER',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        teacher_id = res.data['id']
        teacher_password = res.data['initial_password']

        res = self.client.post('/api/v1/users/', {
            'name': 'Bisi Bursar',
            'email': 'bisi@bright.test',
            'phone': '+2348030000003',
            'role': 'STAFF',
            'permissions': ['finance'],
            'password': 'bursar123',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)

        # Create class and subject, assign teacher
        res = self.client.post('/api/v1/classes/', {
            'name': 'JSS 1A',
            'section': 'JUNIOR_SECONDARY',
            'order': 1,
            'class_teacher': teacher_id,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        class_id = res.data['id']

        res = self.client.post('/api/v1/subjects/', {'name': 'Mathematics', 'code': 'MTH'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        subject_id = res.data['id']

        res = self.client.post('/api/v1/class-subjects/', {
            'class_group': class_id,
            'subject': subject_id,
            'teacher': teacher_id,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        offering_id = res.data['id']

        # Parent phone is required
        res = self.client.post('/api/v1/students/', {
            'first_name': 'Chidi',
            'last_name': 'Okafor',
            'class_group': class_id,
            'parent_phone': '',
        }, format='json')
        self.assertEqual(res.status_code, 400)

        res = self.client.post('/api/v1/students/', {
            'first_name': 'Chidi',
            'last_name': 'Okafor',
            'class_group': class_id,
            'parent_phone': '08031234567',
            'parent_name': 'Mr Okafor',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        student_id = res.data['id']
        reg_number = res.data['reg_number']
        student_password = res.data['initial_password']
        self.assertTrue(reg_number)
        self.assertTrue(student_password)

        # Second student for ranking
        res = self.client.post('/api/v1/students/', {
            'first_name': 'Ngozi',
            'last_name': 'Eze',
            'class_group': class_id,
            'parent_phone': '08037654321',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        student2_id = res.data['id']

        # Teacher logs in with phone
        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': '0803 000 0002',
            'password': teacher_password,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        teacher_token = res.data['access']
        self.auth(teacher_token)

        # Email-less phone login works; student login with reg number
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': reg_number,
            'password': student_password,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        student_token = res.data['access']
        self.assertEqual(res.data['user']['role'], 'STUDENT')

        self.auth(teacher_token)
        # Teacher can see assigned class/student
        res = self.client.get(f'/api/v1/students/?class_group={class_id}')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), 2)

        # Curriculum: generate weeks and questions
        res = self.client.post('/api/v1/curriculum/weeks/generate/', {
            'class_subject': offering_id,
            'term': term['id'],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(len(res.data), 12)
        week_id = res.data[0]['id']

        res = self.client.patch(f'/api/v1/curriculum/weeks/{week_id}/', {'topic': 'Number bases'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['topic'], 'Number bases')
        res = self.client.post(f'/api/v1/curriculum/weeks/{week_id}/toggle-covered/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['is_covered'])
        self.assertTrue(res.data['covered_at'])

        # Questions: min 4 options enforced
        res = self.client.post('/api/v1/curriculum/questions/', {
            'curriculum_week': week_id,
            'question_text': 'Convert 101 base 2 to base 10.',
            'options': ['3', '5', '7'],
            'correct_index': 1,
        }, format='json')
        self.assertEqual(res.status_code, 400)

        q_ids = []
        for idx in range(3):
            res = self.client.post('/api/v1/curriculum/questions/', {
                'curriculum_week': week_id,
                'question_text': f'Question {idx + 1} about number bases?',
                'options': ['1', '2', '3', '4'],
                'correct_index': idx % 4,
            }, format='json')
            self.assertEqual(res.status_code, 201, res.data)
            q_ids.append(res.data['id'])

        res = self.client.get(f'/api/v1/curriculum/questions/?class_subject={offering_id}&term={term["id"]}')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), 3)

        res = self.client.get(f'/api/v1/curriculum/questions/random/?class_subject={offering_id}&term={term["id"]}&count=2')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['count'], 2)

        res = self.client.get(f'/api/v1/curriculum/export/?class_subject={offering_id}&term={term["id"]}&count=2&title=Midterm&mode=random&answers=1')
        self.assertEqual(res.status_code, 200)
        self.assertIn('wordprocessingml', res['Content-Type'])
        self.assertTrue(res.content.startswith(b'PK'))

        # Attendance reminder then mark on weekday
        weekday = date.today()
        while weekday.weekday() >= 5:
            weekday -= timedelta(days=1)
        res = self.client.get('/api/v1/attendance/reminders/')
        self.assertEqual(res.status_code, 200)
        self.assertIn(str(class_id), [item['class_group_id'] for item in res.data['reminders']])
        res = self.client.post('/api/v1/attendance/mark/', {
            'class_group': class_id,
            'date': weekday.isoformat(),
            'records': [
                {'student_id': student_id, 'status': 'PRESENT'},
                {'student_id': student2_id, 'status': 'ABSENT'},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(f'/api/v1/attendance/?class_group={class_id}&date={weekday.isoformat()}')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['marked'])
        self.assertEqual(len(res.data['records']), 2)
        res = self.client.get('/api/v1/attendance/reminders/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['reminders'], [])

        # Scores by subject teacher (secondary)
        res = self.client.get(f'/api/v1/assessment/scores/?class_subject={offering_id}&term={term["id"]}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data['rows']), 2)
        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': offering_id,
            'term': term['id'],
            'rows': [
                {'student_id': student_id, 'ca1': 18, 'ca2': 17, 'exam': 55},
                {'student_id': student2_id, 'ca1': 12, 'ca2': 10, 'exam': 35},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['updated'], 2)

        # Results for class teacher
        res = self.client.get(f'/api/v1/assessment/results/?class_group={class_id}&term={term["id"]}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data['students']), 2)
        rows = {row['student_id']: row for row in res.data['students']}
        self.assertEqual(rows[student_id]['total_score'], 90)
        self.assertEqual(rows[student_id]['position'], 1)
        self.assertEqual(rows[student2_id]['position'], 2)

        # Student sees only own result
        self.auth(student_token)
        res = self.client.get('/api/v1/assessment/results/my/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data['students']), 1)
        self.assertEqual(res.data['students'][0]['student_id'], student_id)
        # Student cannot access score entry
        res = self.client.get(f'/api/v1/assessment/scores/?class_subject={offering_id}&term={term["id"]}')
        self.assertEqual(res.status_code, 403)

        # Finance staff scoped to finance module
        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': '08030000003',
            'password': 'bursar123',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.auth(res.data['access'])
        # Staff without students module cannot list users
        res = self.client.get('/api/v1/users/')
        self.assertEqual(res.status_code, 403)

        # Class fee, student charge, discount, payment, expense
        res = self.client.post('/api/v1/finance/fees/', {
            'term': term['id'], 'class_group': class_id, 'kind': 'TUITION',
            'name': 'Tuition Fee', 'amount': 50000,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.post('/api/v1/finance/fees/', {
            'term': term['id'], 'student': student_id, 'kind': 'ADDITIONAL',
            'name': 'Excursion', 'amount': 5000,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.post('/api/v1/finance/discounts/', {
            'term': term['id'], 'student': student_id, 'name': 'Sibling', 'amount': 10000,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.post('/api/v1/finance/payments/', {
            'term': term['id'], 'student': student_id, 'amount': 30000,
            'method': 'CASH', 'paid_on': date.today().isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.post('/api/v1/finance/expenses/', {
            'term': term['id'], 'description': 'Diesel', 'category': 'Utilities',
            'amount': 12000, 'spent_on': date.today().isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)

        res = self.client.get(f'/api/v1/finance/summary/?term={term["id"]}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['expected'], '95000.00')
        self.assertEqual(res.data['collected'], '30000.00')
        self.assertEqual(res.data['outstanding'], '65000.00')
        self.assertEqual(res.data['expenses'], '12000.00')
        self.assertEqual(res.data['net'], '18000.00')

        res = self.client.get(f'/api/v1/finance/ledger/?term={term["id"]}')
        self.assertEqual(res.status_code, 200, res.data)
        ledger = {row['student_id']: row for row in res.data['rows']}
        self.assertEqual(ledger[student_id]['expected'], '45000.00')
        self.assertEqual(ledger[student_id]['balance'], '15000.00')
        self.assertEqual(ledger[student_id]['status'], 'PARTIAL')
        self.assertEqual(ledger[student2_id]['status'], 'OWING')

        # Cross-school isolation
        self.client.credentials()
        reg2 = self.register_school(name='Other School', email='admin@other.test', phone='08039999999')
        self.auth(reg2['access'])
        res = self.client.get(f'/api/v1/classes/{class_id}/')
        self.assertEqual(res.status_code, 404)
        res = self.client.get(f'/api/v1/students/{student_id}/')
        self.assertEqual(res.status_code, 404)
        res = self.client.get(f'/api/v1/finance/ledger/?term={term["id"]}')
        self.assertEqual(res.status_code, 404)

    def test_nursery_class_teacher_score_permissions_and_midterm(self):
        reg = self.register_school(name='Little Stars', email='admin@stars.test', phone='08040000001')
        self.auth(reg['access'])
        term = reg['term']
        School.objects.filter(pk=reg['user']['school']['id']).first()
        term_obj = Term.objects.get(pk=term['id'])
        self.assertIsNotNone(term_obj.meta['mid_term_date'])

        res = self.client.post('/api/v1/users/', {
            'name': 'Class Teacher', 'phone': '08040000002', 'role': 'TEACHER',
        }, format='json')
        teacher_id = res.data['id']
        teacher_password = res.data['initial_password']
        res = self.client.post('/api/v1/users/', {
            'name': 'Subject Teacher', 'phone': '08040000003', 'role': 'TEACHER',
        }, format='json')
        subject_teacher_id = res.data['id']
        subject_teacher_password = res.data['initial_password']

        res = self.client.post('/api/v1/classes/', {
            'name': 'Primary 2', 'section': 'PRIMARY', 'class_teacher': teacher_id,
        }, format='json')
        class_id = res.data['id']
        res = self.client.post('/api/v1/subjects/', {'name': 'English'}, format='json')
        subject_id = res.data['id']
        res = self.client.post('/api/v1/class-subjects/', {
            'class_group': class_id, 'subject': subject_id, 'teacher': subject_teacher_id,
        }, format='json')
        offering_id = res.data['id']
        res = self.client.post('/api/v1/students/', {
            'first_name': 'Tobi', 'last_name': 'Ade', 'class_group': class_id,
            'parent_phone': '08041111111',
        }, format='json')
        student_id = res.data['id']

        # Subject teacher cannot enter primary scores; class teacher can
        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': '08040000003', 'password': subject_teacher_password,
        }, format='json')
        self.auth(res.data['access'])
        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': offering_id, 'term': term['id'],
            'rows': [{'student_id': student_id, 'ca1': 10, 'ca2': 10, 'exam': 30}],
        }, format='json')
        self.assertEqual(res.status_code, 403)

        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': '08040000002', 'password': teacher_password,
        }, format='json')
        self.auth(res.data['access'])
        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': offering_id, 'term': term['id'],
            'rows': [{'student_id': student_id, 'ca1': 15, 'ca2': 18, 'exam': 50}],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class SeedQATests(TestCase):
    def test_seed_qa_is_idempotent_and_resets_only_qa_school(self):
        other = School.objects.create(
            name='Existing Dev School', slug='existing-dev', code='EXIST',
            email='existing@dev.test',
        )
        out = StringIO()
        call_command('seed_qa', '--reset', '--json', stdout=out)
        data = json.loads(out.getvalue())
        self.assertEqual(data['school']['name'], seed_qa_command.QA_SCHOOL_NAME)
        self.assertEqual(data['term']['total_weeks'], 12)
        self.assertEqual(Student.objects.filter(school__slug=seed_qa_command.QA_SLUG).count(), 4)
        self.assertEqual(ClassGroup.objects.filter(school__slug=seed_qa_command.QA_SLUG).count(), 2)
        self.assertEqual(Subject.objects.filter(school__slug=seed_qa_command.QA_SLUG).count(), 2)
        self.assertEqual(ClassSubject.objects.filter(class_group__school__slug=seed_qa_command.QA_SLUG).count(), 4)
        self.assertEqual(CurriculumWeek.objects.filter(class_subject__class_group__school__slug=seed_qa_command.QA_SLUG).count(), 12)
        self.assertEqual(Question.objects.filter(curriculum_week__class_subject__class_group__school__slug=seed_qa_command.QA_SLUG).count(), 4)
        self.assertEqual(User.objects.filter(school__slug=seed_qa_command.QA_SLUG).count(), 9)

        # Running again without --reset leaves the fixture untouched.
        school_id = data['school']['id']
        repeat_out = StringIO()
        call_command('seed_qa', '--json', stdout=repeat_out)
        repeated = json.loads(repeat_out.getvalue())
        self.assertEqual(repeated['school']['id'], school_id)
        self.assertEqual(repeated['fixture']['questions'], 4)
        self.assertEqual(Student.objects.filter(school__slug=seed_qa_command.QA_SLUG).count(), 4)

        call_command('seed_qa', '--reset', '--json', stdout=StringIO())
        self.assertEqual(School.objects.filter(slug=seed_qa_command.QA_SLUG).count(), 1)
        self.assertEqual(Student.objects.filter(school__slug=seed_qa_command.QA_SLUG).count(), 4)
        self.assertTrue(School.objects.filter(pk=other.pk).exists())

        # QA account can log in with phone and the seeded password.
        client = APIClient()
        res = client.post('/api/v1/auth/login/', {
            'identifier': '08039990003', 'password': 'QaMaths123!',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['user']['role'], 'TEACHER')


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class RolePermissionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        out = StringIO()
        call_command('seed_qa', '--reset', '--json', stdout=out)
        self.qa = json.loads(out.getvalue())
        self.term_id = self.qa['term']['id']
        self.offerings = self.qa['offerings']
        self.classes = {item['name']: item['id'] for item in self.qa['classes']}

    def login(self, identifier, password):
        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': identifier, 'password': password,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return res.data

    def weekday(self):
        day = timezone.localdate()
        while day.weekday() >= 5:
            day -= timedelta(days=1)
        return day.isoformat()

    def test_role_permissions_and_scoping(self):
        maths_id = self.offerings['jss_maths']['id']
        english_id = self.offerings['jss_english']['id']
        jss_id = self.classes['JSS 1A']
        primary_id = self.classes['Primary 4A']
        jss_students = list(
            Student.objects.filter(class_group_id=jss_id).order_by('reg_number')
        )
        self.assertEqual(len(jss_students), 2)

        # Subject teacher (secondary): can manage own subject only, not attendance/results/finance.
        self.login('08039990003', 'QaMaths123!')
        res = self.client.get('/api/v1/classes/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual([item['id'] for item in res.data], [jss_id])
        res = self.client.get('/api/v1/class-subjects/')
        self.assertEqual(
            {item['id'] for item in res.data},
            {self.offerings['jss_maths']['id'], self.offerings['jss_english']['id']},
        )
        res = self.client.get(
            f'/api/v1/assessment/scores/?class_subject={maths_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data['rows']), 2)
        res = self.client.get(
            f'/api/v1/assessment/scores/?class_subject={english_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': english_id, 'term': self.term_id,
            'rows': [{'student_id': str(jss_students[0].id), 'ca1': 1, 'ca2': 1, 'exam': 1}],
        }, format='json')
        self.assertEqual(res.status_code, 403)
        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': maths_id, 'term': self.term_id,
            'rows': [
                {'student_id': str(student.id), 'ca1': 14, 'ca2': 13, 'exam': 43}
                for student in jss_students
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(
            f'/api/v1/assessment/results/?class_group={jss_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.post('/api/v1/attendance/mark/', {
            'class_group': jss_id, 'date': self.weekday(),
            'records': [{'student_id': str(jss_students[0].id), 'status': 'PRESENT'}],
        }, format='json')
        self.assertEqual(res.status_code, 403)
        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 403)
        res = self.client.get('/api/v1/users/')
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/curriculum/weeks/?class_subject={maths_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data), 12)
        res = self.client.get(
            f'/api/v1/curriculum/questions/?class_subject={maths_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), 4)

        # Class teacher of a secondary class: can mark attendance and view results,
        # but can only enter scores for the subject they teach.
        self.login('08039990004', 'QaEnglish123!')
        res = self.client.post('/api/v1/attendance/mark/', {
            'class_group': jss_id, 'date': self.weekday(),
            'records': [
                {'student_id': str(student.id), 'status': 'PRESENT'}
                for student in jss_students
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.post('/api/v1/attendance/mark/', {
            'class_group': primary_id, 'date': self.weekday(),
            'records': [{'student_id': 'not-a-student', 'status': 'PRESENT'}],
        }, format='json')
        self.assertEqual(res.status_code, 403)
        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': maths_id, 'term': self.term_id,
            'rows': [
                {'student_id': str(student.id), 'ca1': 10, 'ca2': 10, 'exam': 30}
                for student in jss_students
            ],
        }, format='json')
        self.assertEqual(res.status_code, 403)
        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': english_id, 'term': self.term_id,
            'rows': [
                {'student_id': str(jss_students[0].id), 'ca1': 15, 'ca2': 14, 'exam': 45},
                {'student_id': str(jss_students[1].id), 'ca1': 10, 'ca2': 12, 'exam': 35},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(
            f'/api/v1/assessment/results/?class_group={jss_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data['students']), 2)

        # Primary class teacher: marks attendance and results for own class only.
        self.login('08039990002', 'QaPrimary123!')
        primary_students = list(
            Student.objects.filter(class_group_id=primary_id).order_by('reg_number')
        )
        res = self.client.post('/api/v1/attendance/mark/', {
            'class_group': primary_id, 'date': self.weekday(),
            'records': [
                {'student_id': str(student.id), 'status': 'PRESENT'}
                for student in primary_students
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(
            f'/api/v1/assessment/results/?class_group={primary_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(
            f'/api/v1/assessment/scores/?class_subject={maths_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 403)

        # Finance staff: finance only; curriculum/scores/attendance writes are denied.
        self.login('08039990005', 'QaBursar123!')
        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(f'/api/v1/finance/ledger/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(
            f'/api/v1/curriculum/weeks/?class_subject={maths_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/assessment/scores/?class_subject={maths_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.post('/api/v1/attendance/mark/', {
            'class_group': primary_id, 'date': self.weekday(),
            'records': [{'student_id': str(primary_students[0].id), 'status': 'PRESENT'}],
        }, format='json')
        self.assertEqual(res.status_code, 403)
        res = self.client.get('/api/v1/users/')
        self.assertEqual(res.status_code, 403)

        # Student: scoped to own profile/class/results; no staff or finance access.
        self.login('QADEMO/2026/0001', 'QaStudent123!')
        res = self.client.get('/api/v1/students/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), 1)
        self.assertEqual(res.data[0]['reg_number'], 'QADEMO/2026/0001')
        res = self.client.get('/api/v1/classes/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual([item['id'] for item in res.data], [primary_id])
        res = self.client.get('/api/v1/assessment/results/my/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(len(res.data['students']), 1)
        self.assertEqual(res.data['students'][0]['reg_number'], 'QADEMO/2026/0001')
        res = self.client.get(
            f'/api/v1/assessment/results/?class_group={jss_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/assessment/scores/?class_subject={english_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/curriculum/weeks/?class_subject={maths_id}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.post('/api/v1/attendance/mark/', {
            'class_group': primary_id, 'date': self.weekday(),
            'records': [{'student_id': str(primary_students[0].id), 'status': 'PRESENT'}],
        }, format='json')
        self.assertEqual(res.status_code, 403)
