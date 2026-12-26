from datetime import date, timedelta
from io import StringIO
import json
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

import accounts.management.commands.seed_qa as seed_qa_command
from academics.models import ClassGroup, ClassSubject, Student, StudentSubject, Subject
from accounts.models import User
from attendance.models import AttendanceRecord
from finance.models import Discount, FeeItem, Payment, StudentFeeCharge
from questionbank.models import CurriculumWeek, Question
from schools.models import School, Term


def latest_weekday(day=None):
    day = day or timezone.localdate()
    while day.weekday() >= 5:
        day -= timedelta(days=1)
    return day


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class MVPFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def register_school(self, name='Bright Future Academy', email='admin@bright.test', phone='08030000001'):
        start = latest_weekday()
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


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class PhaseTwoHardeningTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.reg = self.register_school()
        self.auth(self.reg['access'])
        self.admin_id = self.reg['user']['id']
        self.term_id = self.reg['term']['id']

    def register_school(self, name='Bright Future Academy', email='admin@bright.test', phone='08030000001'):
        start = latest_weekday()
        end = start + timedelta(days=83)
        res = self.client.post('/api/v1/auth/register/', {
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
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def login(self, identifier, password):
        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': identifier, 'password': password,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.auth(res.data['access'])
        return res

    def make_user(self, role, phone, name='Teacher', email=None, permissions=None):
        payload = {'name': name, 'phone': phone, 'role': role}
        if email:
            payload['email'] = email
        if permissions is not None:
            payload['permissions'] = permissions
        res = self.client.post('/api/v1/users/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def make_teacher(self, phone, name='Teacher', email=None):
        data = self.make_user('TEACHER', phone, name=name, email=email)
        return data, data['initial_password']

    def make_class(self, name='JSS 1A', section='JUNIOR_SECONDARY', teacher_id=None):
        payload = {'name': name, 'section': section, 'order': 1}
        if teacher_id:
            payload['class_teacher'] = teacher_id
        res = self.client.post('/api/v1/classes/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def make_subject(self, name='Mathematics', code='MTH'):
        res = self.client.post('/api/v1/subjects/', {'name': name, 'code': code}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def make_offering(self, class_id, subject_id, teacher_id):
        res = self.client.post('/api/v1/class-subjects/', {
            'class_group': class_id, 'subject': subject_id, 'teacher': teacher_id,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def make_student(self, class_id, first_name='Chidi', last_name='Okafor', parent_phone='08031234567'):
        res = self.client.post('/api/v1/students/', {
            'first_name': first_name,
            'last_name': last_name,
            'class_group': class_id,
            'parent_phone': parent_phone,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def weekday(self):
        day = timezone.localdate()
        while day.weekday() >= 5:
            day -= timedelta(days=1)
        return day

    def test_results_rank_against_full_class_and_secondary_enrollment_scopes_roster(self):
        teacher, teacher_password = self.make_teacher('08050000002', name='Tunde Teacher')
        class_data = self.make_class(teacher_id=teacher['id'])
        maths = self.make_subject('Mathematics', 'MTH')
        english = self.make_subject('English Language', 'ENG')
        maths_offering = self.make_offering(class_data['id'], maths['id'], teacher['id'])
        english_offering = self.make_offering(class_data['id'], english['id'], teacher['id'])
        student1 = self.make_student(class_data['id'], 'Chidi', 'Okafor', '08031234567')
        student2 = self.make_student(class_data['id'], 'Ngozi', 'Eze', '08037654321')

        res = self.client.put('/api/v1/assessment/scores/bulk/', {
            'class_subject': maths_offering['id'],
            'term': self.term_id,
            'rows': [
                {'student_id': student1['id'], 'ca1': 20, 'ca2': 20, 'exam': 50},
                {'student_id': student2['id'], 'ca1': 10, 'ca2': 10, 'exam': 30},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)

        # Student-only results keep class-wide positions instead of always returning 1.
        self.login(student1['reg_number'], student1['initial_password'])
        res = self.client.get('/api/v1/assessment/results/my/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['students'][0]['position'], 1)
        self.login(student2['reg_number'], student2['initial_password'])
        res = self.client.get('/api/v1/assessment/results/my/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['students'][0]['position'], 2)

        # Removing a secondary enrollment removes that student from the subject roster/results.
        StudentSubject.objects.filter(
            student_id=student2['id'], class_subject_id=english_offering['id']
        ).delete()
        self.login('08050000002', teacher_password)
        res = self.client.get(
            f'/api/v1/assessment/scores/?class_subject={english_offering["id"]}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual([row['student_id'] for row in res.data['rows']], [student1['id']])

        res = self.client.get(
            f'/api/v1/assessment/results/?class_group={class_data["id"]}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        rows = {row['student_id']: row for row in res.data['students']}
        self.assertEqual([s['subject_name'] for s in rows[student1['id']]['subjects']], ['English Language', 'Mathematics'])
        self.assertEqual([s['subject_name'] for s in rows[student2['id']]['subjects']], ['Mathematics'])

        # No enrollments means an empty roster, never a fallback to the whole class.
        StudentSubject.objects.filter(class_subject_id=maths_offering['id']).delete()
        res = self.client.get(
            f'/api/v1/assessment/scores/?class_subject={maths_offering["id"]}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['rows'], [])

    def test_school_config_validation_default_scale_and_self_deactivation_guard(self):
        res = self.client.get('/api/v1/school-config/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['rating_scale'])

        for payload in [
            {'ca1_max': 0},
            {'pass_threshold': 70, 'distinction_threshold': 60},
            {'rating_scale': [{'grade': 'A', 'min': 80, 'max': 70}]},
            {'rating_scale': []},
        ]:
            res = self.client.patch('/api/v1/school-config/', payload, format='json')
            self.assertEqual(res.status_code, 400, (payload, res.data))

        res = self.client.patch(f'/api/v1/users/{self.admin_id}/', {'is_active': False}, format='json')
        self.assertEqual(res.status_code, 400, res.data)

    def test_term_invariants_and_duplicate(self):
        res = self.client.post('/api/v1/terms/', {
            'name': 'SECOND', 'academic_year': '2026/2027',
            'start_date': (date.today() + timedelta(days=120)).isoformat(),
            'end_date': (date.today() + timedelta(days=180)).isoformat(),
            'is_current': False,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        second_id = res.data['id']

        res = self.client.post('/api/v1/terms/', {
            'name': 'SECOND', 'academic_year': '2026/2027',
            'start_date': (date.today() + timedelta(days=200)).isoformat(),
            'end_date': (date.today() + timedelta(days=260)).isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)

        res = self.client.patch(f'/api/v1/terms/{self.term_id}/', {'is_current': False}, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        res = self.client.delete(f'/api/v1/terms/{self.term_id}/')
        self.assertEqual(res.status_code, 400, res.data)

        res = self.client.post(f'/api/v1/terms/{second_id}/set-current/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['is_current'])
        self.assertFalse(Term.objects.get(pk=self.term_id).is_current)

        res = self.client.delete(f'/api/v1/terms/{self.term_id}/')
        self.assertEqual(res.status_code, 204)

    def test_inactive_student_login_reactivation_and_password_update(self):
        teacher, _ = self.make_teacher('08050000003')
        class_data = self.make_class(name='Primary 4A', section='PRIMARY', teacher_id=teacher['id'])
        student = self.make_student(class_data['id'])
        self.login(student['reg_number'], student['initial_password'])
        self.auth(self.reg['access'])

        res = self.client.patch(f'/api/v1/students/{student["id"]}/', {'status': 'INACTIVE'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        linked = Student.objects.select_related('user').get(pk=student['id']).user
        self.assertFalse(linked.is_active)
        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': student['reg_number'], 'password': student['initial_password'],
        }, format='json')
        self.assertEqual(res.status_code, 401)

        self.auth(self.reg['access'])
        res = self.client.patch(f'/api/v1/students/{student["id"]}/', {
            'status': 'ACTIVE', 'password': 'newpass123', 'first_name': 'Chidi',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['initial_password'], 'newpass123')
        linked.refresh_from_db()
        self.assertTrue(linked.is_active)
        self.client.credentials()
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': student['reg_number'], 'password': student['initial_password'],
        }, format='json')
        self.assertEqual(res.status_code, 401)
        res = self.client.post('/api/v1/auth/login/', {
            'identifier': student['reg_number'], 'password': 'newpass123',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)

    def test_class_delete_cleans_user_account_and_subject_delete_blocked_in_use(self):
        teacher, _ = self.make_teacher('08050000004')
        class_data = self.make_class(teacher_id=teacher['id'])
        student = self.make_student(class_data['id'])
        user_id = Student.objects.select_related('user').get(pk=student['id']).user_id
        subject = self.make_subject()
        offering = self.make_offering(class_data['id'], subject['id'], teacher['id'])

        res = self.client.delete(f'/api/v1/subjects/{subject["id"]}/')
        self.assertEqual(res.status_code, 400, res.data)
        res = self.client.delete(f'/api/v1/class-subjects/{offering["id"]}/')
        self.assertEqual(res.status_code, 204)
        res = self.client.delete(f'/api/v1/subjects/{subject["id"]}/')
        self.assertEqual(res.status_code, 204)

        res = self.client.delete(f'/api/v1/classes/{class_data["id"]}/')
        self.assertEqual(res.status_code, 204)
        self.assertFalse(User.objects.filter(pk=user_id).exists())
        self.assertFalse(Student.objects.filter(pk=student['id']).exists())

    def test_attendance_rejects_partial_duplicate_and_malformed_rows(self):
        teacher, _ = self.make_teacher('08050000005')
        class_data = self.make_class(teacher_id=teacher['id'])
        student1 = self.make_student(class_data['id'], 'Chidi', 'Okafor', '08031234567')
        student2 = self.make_student(class_data['id'], 'Ngozi', 'Eze', '08037654321')
        day = self.weekday().isoformat()
        url = '/api/v1/attendance/mark/'

        invalid_payloads = [
            {'class_group': class_data['id'], 'date': day, 'records': [
                {'student_id': student1['id'], 'status': 'PRESENT'},
            ]},
            {'class_group': class_data['id'], 'date': day, 'records': [
                {'student_id': student1['id'], 'status': 'PRESENT'},
                {'student_id': student1['id'], 'status': 'ABSENT'},
            ]},
            {'class_group': class_data['id'], 'date': day, 'records': [
                'not-a-row',
                {'student_id': student2['id'], 'status': 'PRESENT'},
            ]},
        ]
        for payload in invalid_payloads:
            res = self.client.post(url, payload, format='json')
            self.assertEqual(res.status_code, 400, (payload, res.data))
        self.assertEqual(AttendanceRecord.objects.filter(school_id=self.reg['user']['school']['id']).count(), 0)

        # A legacy partial record still counts as unmarked for both the page and reminders.
        AttendanceRecord.objects.create(
            school_id=self.reg['user']['school']['id'],
            student_id=student1['id'],
            date=self.weekday(),
            status='PRESENT',
        )
        res = self.client.get(f'/api/v1/attendance/?class_group={class_data["id"]}&date={day}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['marked'])
        res = self.client.get('/api/v1/attendance/reminders/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn(class_data['id'], [item['class_group_id'] for item in res.data['reminders']])

        res = self.client.post(url, {
            'class_group': class_data['id'], 'date': day,
            'records': [
                {'student_id': student1['id'], 'status': 'PRESENT'},
                {'student_id': student2['id'], 'status': 'ABSENT'},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(f'/api/v1/attendance/?class_group={class_data["id"]}&date={day}')
        self.assertTrue(res.data['marked'])
        res = self.client.get('/api/v1/attendance/reminders/')
        self.assertNotIn(class_data['id'], [item['class_group_id'] for item in res.data['reminders']])

    def test_malformed_uuids_return_400_instead_of_500(self):
        urls = [
            '/api/v1/attendance/?class_group=not-a-uuid',
            '/api/v1/assessment/results/?class_group=not-a-uuid&term=not-a-uuid',
            '/api/v1/class-subjects/not-a-uuid/',
        ]
        for url in urls:
            res = self.client.get(url)
            self.assertIn(res.status_code, (400, 404), (url, getattr(res, 'data', None)))

    def test_attendance_reminder_command_invalid_date_and_marks(self):
        teacher, _ = self.make_teacher('08050000006', name='Class Teacher', email='teacher@bright.test')
        class_data = self.make_class(teacher_id=teacher['id'])
        student1 = self.make_student(class_data['id'], 'Chidi', 'Okafor', '08031234567')
        student2 = self.make_student(class_data['id'], 'Ngozi', 'Eze', '08037654321')

        with self.assertRaises(CommandError):
            call_command('send_attendance_reminders', date='not-a-date', stdout=StringIO())

        with patch('attendance.management.commands.send_attendance_reminders.send_email') as send_email:
            call_command('send_attendance_reminders', stdout=StringIO())
            recipients = [call.kwargs.get('to') for call in send_email.call_args_list]
            self.assertIn('teacher@bright.test', recipients)

            self.client.post('/api/v1/attendance/mark/', {
                'class_group': class_data['id'],
                'date': self.weekday().isoformat(),
                'records': [
                    {'student_id': student1['id'], 'status': 'PRESENT'},
                    {'student_id': student2['id'], 'status': 'PRESENT'},
                ],
            }, format='json')
            send_email.reset_mock()
            call_command('send_attendance_reminders', stdout=StringIO())
            recipients = [call.kwargs.get('to') for call in send_email.call_args_list]
            self.assertNotIn('teacher@bright.test', recipients)

    def test_finance_no_fee_status_patch_clear_and_inactive_involved_student(self):
        teacher, _ = self.make_teacher('08050000007')
        class_data = self.make_class(teacher_id=teacher['id'])
        student1 = self.make_student(class_data['id'], 'Chidi', 'Okafor', '08031234567')
        student2 = self.make_student(class_data['id'], 'Ngozi', 'Eze', '08037654321')

        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['no_fee'], 2)
        self.assertEqual(res.data['fully_paid'], 0)
        res = self.client.get(f'/api/v1/finance/ledger/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual({row['status'] for row in res.data['rows']}, {'NO_FEE'})

        res = self.client.post('/api/v1/finance/fees/', {
            'term': self.term_id, 'class_group': class_data['id'], 'kind': 'TUITION',
            'name': 'Tuition', 'amount': 50000,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        fee_id = res.data['id']
        res = self.client.patch(f'/api/v1/finance/fees/{fee_id}/', {
            'class_group': None, 'student': student1['id'],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIsNone(res.data['class_group'])
        self.assertEqual(str(res.data['student']), student1['id'])
        res = self.client.patch(f'/api/v1/finance/fees/{fee_id}/', {
            'class_group': None, 'student': None,
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)

        # Payment with no fee still shows in the ledger even after the student leaves.
        res = self.client.post('/api/v1/finance/payments/', {
            'term': self.term_id, 'student': student2['id'], 'amount': 5000,
            'method': 'CASH', 'paid_on': date.today().isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.patch(f'/api/v1/students/{student2["id"]}/', {'status': 'INACTIVE'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.get(f'/api/v1/finance/ledger/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        ledger = {row['student_id']: row for row in res.data['rows']}
        self.assertIn(student2['id'], ledger)
        self.assertEqual(ledger[student2['id']]['paid'], '5000.00')
        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['students'], 1)

    def test_questionbank_scoping_week_bounds_and_export_count_validation(self):
        teacher_a, teacher_a_password = self.make_teacher('08050000008', name='Teacher A')
        teacher_b, teacher_b_password = self.make_teacher('08050000009', name='Teacher B')
        class_data = self.make_class()
        subject_a = self.make_subject('Mathematics', 'MTH')
        subject_b = self.make_subject('English', 'ENG')
        offering_a = self.make_offering(class_data['id'], subject_a['id'], teacher_a['id'])
        offering_b = self.make_offering(class_data['id'], subject_b['id'], teacher_b['id'])
        week_a = self.client.post('/api/v1/curriculum/weeks/', {
            'class_subject': offering_a['id'], 'term': self.term_id, 'week_number': 1,
        }, format='json')
        self.assertEqual(week_a.status_code, 201, week_a.data)
        week_b = self.client.post('/api/v1/curriculum/weeks/', {
            'class_subject': offering_b['id'], 'term': self.term_id, 'week_number': 1,
        }, format='json')
        self.assertEqual(week_b.status_code, 201, week_b.data)

        res = self.client.post('/api/v1/curriculum/weeks/', {
            'class_subject': offering_a['id'], 'term': self.term_id, 'week_number': 13,
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)

        res = self.client.post('/api/v1/curriculum/questions/', {
            'curriculum_week': week_a.data['id'],
            'question_text': 'What is 2 + 2?',
            'options': ['2', '3', '4', '5'],
            'correct_index': 2,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        question_id = res.data['id']

        # Invalid export count and teacher/offering isolation.
        res = self.client.get(
            f'/api/v1/curriculum/export/?class_subject={offering_a["id"]}&term={self.term_id}&count=abc'
        )
        self.assertEqual(res.status_code, 400, res.data)
        res = self.client.get(
            f'/api/v1/curriculum/export/?class_subject={offering_a["id"]}&term={self.term_id}&count=201'
        )
        self.assertEqual(res.status_code, 400, res.data)

        self.login('08050000008', teacher_a_password)
        res = self.client.get(
            f'/api/v1/curriculum/questions/random/?class_subject={offering_b["id"]}&term={self.term_id}&count=1'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/curriculum/export/?class_subject={offering_b["id"]}&term={self.term_id}&count=1'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.patch(f'/api/v1/curriculum/questions/{question_id}/', {
            'curriculum_week': week_b.data['id'],
        }, format='json')
        self.assertEqual(res.status_code, 403)
        res = self.client.patch(f'/api/v1/curriculum/questions/{question_id}/', {
            'question_text': 'What is two plus two?',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)

        self.login('08050000009', teacher_b_password)
        res = self.client.patch(f'/api/v1/curriculum/questions/{question_id}/', {
            'question_text': 'Hijacked?',
        }, format='json')
        self.assertIn(res.status_code, (403, 404))

        # Results-only staff cannot read or export the question bank.
        self.auth(self.reg['access'])
        staff = self.make_user(
            'STAFF', '08050000010', name='Results Staff', email='results@bright.test',
            permissions=['results'],
        )
        self.login('08050000010', staff['initial_password'])
        res = self.client.get(
            f'/api/v1/curriculum/questions/random/?class_subject={offering_a["id"]}&term={self.term_id}&count=1'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/curriculum/export/?class_subject={offering_a["id"]}&term={self.term_id}&count=1'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/curriculum/weeks/?class_subject={offering_a["id"]}&term={self.term_id}'
        )
        self.assertEqual(res.status_code, 403)


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class FinanceFeeScopeTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.reg = self.register_school()
        self.auth(self.reg['access'])
        self.term_id = self.reg['term']['id']

    def register_school(self, name='Bright Future Academy', email='admin@bright.test', phone='08030000001'):
        start = latest_weekday()
        end = start + timedelta(days=83)
        res = self.client.post('/api/v1/auth/register/', {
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
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def make_class(self, name='JSS 1A'):
        res = self.client.post('/api/v1/classes/', {
            'name': name, 'section': 'JUNIOR_SECONDARY', 'order': 1,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def make_student(self, class_id, first_name, last_name, parent_phone):
        res = self.client.post('/api/v1/students/', {
            'first_name': first_name,
            'last_name': last_name,
            'class_group': class_id,
            'parent_phone': parent_phone,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def make_fee(self, payload):
        res = self.client.post('/api/v1/finance/fees/', {
            'term': self.term_id, **payload,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def test_all_student_fee_optional_charges_payment_discounts_and_reversal(self):
        class_data = self.make_class()
        student1 = self.make_student(class_data['id'], 'Chidi', 'Okafor', '08031234567')
        student2 = self.make_student(class_data['id'], 'Ngozi', 'Eze', '08037654321')

        levy = self.make_fee({
            'scope': 'ALL', 'kind': 'ADDITIONAL', 'name': 'ICT Levy', 'amount': 5000,
        })
        self.assertFalse(levy['is_optional'])
        uniform = self.make_fee({
            'scope': 'ALL', 'kind': 'ADDITIONAL', 'name': 'School Uniform',
            'amount': 12000, 'is_optional': True,
        })
        self.assertTrue(uniform['is_optional'])

        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['compulsory_expected'], '10000.00')
        self.assertEqual(res.data['optional_selected'], '0.00')
        self.assertEqual(res.data['expected'], '10000.00')

        # Optional fees are not billed until selected during a payment.
        res = self.client.get(f'/api/v1/finance/ledger/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        rows = {row['student_id']: row for row in res.data['rows']}
        self.assertEqual(rows[student1['id']]['expected'], '5000.00')
        self.assertEqual(rows[student1['id']]['optional_charges'], [])

        res = self.client.post('/api/v1/finance/payments/', {
            'term': self.term_id,
            'student': student1['id'],
            'amount': 5000,
            'method': 'CASH',
            'paid_on': date.today().isoformat(),
            'optional_fee_ids': [uniform['id']],
            'discounts': [
                {'name': 'Scholarship', 'amount': 2000},
                {'name': 'Staff Ward', 'amount': 1000},
            ],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        payment_id = res.data['id']
        self.assertEqual(len(res.data['applied_optional_fees']), 1)
        self.assertEqual(res.data['applied_optional_fees'][0]['name'], 'School Uniform')
        self.assertEqual(
            {row['name'] for row in res.data['applied_discounts']},
            {'Scholarship', 'Staff Ward'},
        )
        self.assertEqual(StudentFeeCharge.objects.filter(student_id=student1['id']).count(), 1)
        self.assertEqual(Discount.objects.filter(payment_id=payment_id).count(), 2)

        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['compulsory_expected'], '10000.00')
        self.assertEqual(res.data['optional_selected'], '12000.00')
        self.assertEqual(res.data['discounts_applied'], '3000.00')
        self.assertEqual(res.data['expected'], '19000.00')
        self.assertEqual(res.data['collected'], '5000.00')
        self.assertEqual(res.data['outstanding'], '14000.00')
        self.assertEqual(res.data['partial'], 1)
        self.assertEqual(res.data['owing'], 2)

        res = self.client.get(f'/api/v1/finance/ledger/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        rows = {row['student_id']: row for row in res.data['rows']}
        row = rows[student1['id']]
        self.assertEqual(row['compulsory'], '5000.00')
        self.assertEqual(row['optional_total'], '12000.00')
        self.assertEqual(row['discount_total'], '3000.00')
        self.assertEqual(row['expected'], '14000.00')
        self.assertEqual(row['balance'], '9000.00')
        self.assertEqual(row['status'], 'PARTIAL')
        self.assertEqual(len(row['optional_charges']), 1)
        self.assertEqual(row['optional_charges'][0]['name'], 'School Uniform')
        self.assertEqual(row['optional_charges'][0]['payment_id'], payment_id)
        self.assertEqual(len(row['discounts']), 2)
        self.assertEqual(rows[student2['id']]['expected'], '5000.00')

        # Optional fee charges are unique per student and cannot be added twice.
        res = self.client.post('/api/v1/finance/payments/', {
            'term': self.term_id,
            'student': student1['id'],
            'amount': 1000,
            'method': 'CASH',
            'paid_on': date.today().isoformat(),
            'optional_fee_ids': [uniform['id']],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('Already added', str(res.data))

        # Inline discounts appear in the discounts API with their payment link.
        res = self.client.get(f'/api/v1/finance/discounts/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        linked = [d for d in res.data if str(d['payment']) == payment_id]
        self.assertEqual({d['name'] for d in linked}, {'Scholarship', 'Staff Ward'})

        # Deleting the payment reverses only its linked charges and discounts.
        res = self.client.delete(f'/api/v1/finance/payments/{payment_id}/')
        self.assertEqual(res.status_code, 204, res.data)
        self.assertEqual(StudentFeeCharge.objects.filter(student_id=student1['id']).count(), 0)
        self.assertEqual(Discount.objects.filter(payment_id=payment_id).count(), 0)
        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['expected'], '10000.00')
        self.assertEqual(res.data['optional_selected'], '0.00')
        self.assertEqual(res.data['discounts_applied'], '0.00')
        self.assertEqual(res.data['outstanding'], '10000.00')

    def test_fee_scope_validation_optional_class_scope_and_discount_guard(self):
        class_a = self.make_class('JSS 1A')
        class_b = self.make_class('JSS 1B')
        student_a = self.make_student(class_a['id'], 'Ada', 'One', '08031111111')
        student_b = self.make_student(class_b['id'], 'Bola', 'Two', '08032222222')

        # Invalid scope/target combinations are rejected.
        res = self.client.post('/api/v1/finance/fees/', {
            'term': self.term_id, 'scope': 'ALL', 'class_group': class_a['id'],
            'kind': 'ADDITIONAL', 'name': 'Bad all fee', 'amount': 1000,
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        res = self.client.post('/api/v1/finance/fees/', {
            'term': self.term_id, 'scope': 'STUDENT', 'student': student_a['id'],
            'is_optional': True, 'kind': 'ADDITIONAL', 'name': 'Bad optional',
            'amount': 1000,
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)

        class_optional = self.make_fee({
            'scope': 'CLASS', 'class_group': class_a['id'], 'is_optional': True,
            'kind': 'ADDITIONAL', 'name': 'Lab Coat', 'amount': 7000,
        })
        compulsory = self.make_fee({
            'scope': 'ALL', 'kind': 'ADDITIONAL', 'name': 'Levy', 'amount': 1000,
        })

        # Optional class fee cannot be selected for a student in another class.
        res = self.client.post('/api/v1/finance/payments/', {
            'term': self.term_id, 'student': student_b['id'], 'amount': 1000,
            'method': 'CASH', 'paid_on': date.today().isoformat(),
            'optional_fee_ids': [class_optional['id']],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('class', str(res.data).lower())

        # Compulsory fees cannot be selected as optional checkboxes.
        res = self.client.post('/api/v1/finance/payments/', {
            'term': self.term_id, 'student': student_a['id'], 'amount': 1000,
            'method': 'CASH', 'paid_on': date.today().isoformat(),
            'optional_fee_ids': [compulsory['id']],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)

        # Inline discounts cannot reduce fees below zero.
        res = self.client.post('/api/v1/finance/payments/', {
            'term': self.term_id, 'student': student_a['id'], 'amount': 500,
            'method': 'CASH', 'paid_on': date.today().isoformat(),
            'discounts': [{'name': 'Too much', 'amount': 2000}],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('discounts', res.data)

        # Same-class optional fee works for any registered student (old or new).
        res = self.client.post('/api/v1/finance/payments/', {
            'term': self.term_id, 'student': student_a['id'], 'amount': 3000,
            'method': 'CASH', 'paid_on': date.today().isoformat(),
            'optional_fee_ids': [class_optional['id']],
            'discounts': [{'name': 'Scholarship', 'amount': 2000}],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.get(f'/api/v1/finance/ledger/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        rows = {row['student_id']: row for row in res.data['rows']}
        self.assertEqual(rows[student_a['id']]['expected'], '6000.00')
        self.assertEqual(rows[student_a['id']]['balance'], '3000.00')
        self.assertEqual(rows[student_b['id']]['expected'], '1000.00')

    def test_cross_school_and_failed_payments_leave_no_finance_records(self):
        own_school_id = self.reg['user']['school']['id']
        class_data = self.make_class()
        student = self.make_student(class_data['id'], 'Ada', 'Own', '08031111111')
        compulsory = self.make_fee({
            'scope': 'ALL', 'kind': 'ADDITIONAL', 'name': 'Levy', 'amount': 1000,
        })
        optional = self.make_fee({
            'scope': 'ALL', 'kind': 'ADDITIONAL', 'name': 'Uniform',
            'amount': 5000, 'is_optional': True,
        })

        other = self.register_school(
            name='Other Academy', email='admin@other.test', phone='08030000002',
        )
        self.auth(other['access'])
        other_class = self.make_class('Other 1A')
        other_student = self.make_student(
            other_class['id'], 'Other', 'Student', '08032222222',
        )
        res = self.client.post('/api/v1/finance/fees/', {
            'term': other['term']['id'], 'scope': 'ALL', 'kind': 'ADDITIONAL',
            'name': 'Other optional', 'amount': 4000, 'is_optional': True,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other_optional = res.data
        self.auth(self.reg['access'])

        base = {
            'term': self.term_id,
            'student': student['id'],
            'amount': 1000,
            'method': 'CASH',
            'paid_on': date.today().isoformat(),
        }
        # Another school's optional fee cannot be attached.
        res = self.client.post('/api/v1/finance/payments/', {
            **base, 'optional_fee_ids': [other_optional['id']],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)

        # Another school's student or duplicate optional selections are rejected.
        res = self.client.post('/api/v1/finance/payments/', {
            **base, 'student': other_student['id'],
            'optional_fee_ids': [optional['id']],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        res = self.client.post('/api/v1/finance/payments/', {
            **base, 'optional_fee_ids': [optional['id'], optional['id']],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)

        # Valid optional fee plus excessive inline discounts is rejected atomically.
        res = self.client.post('/api/v1/finance/payments/', {
            **base,
            'optional_fee_ids': [optional['id']],
            'discounts': [{'name': 'Too much', 'amount': 7000}],
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('discounts', res.data)

        # Failed requests leave no payment, charge or discount behind.
        self.assertFalse(Payment.objects.filter(school_id=own_school_id).exists())
        self.assertFalse(StudentFeeCharge.objects.filter(school_id=own_school_id).exists())
        self.assertFalse(Discount.objects.filter(school_id=own_school_id).exists())
        self.assertEqual(
            Payment.objects.filter(school_id=other['user']['school']['id']).count(), 0
        )

        # A valid retry then succeeds with the full gross and discount totals intact.
        res = self.client.post('/api/v1/finance/payments/', {
            **base,
            'optional_fee_ids': [optional['id']],
            'discounts': [{'name': 'Scholarship', 'amount': 2000}],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.get(f'/api/v1/finance/summary/?term={self.term_id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['compulsory_expected'], '1000.00')
        self.assertEqual(res.data['optional_selected'], '5000.00')
        self.assertEqual(res.data['discounts_applied'], '2000.00')
        self.assertEqual(res.data['expected'], '4000.00')
        self.assertEqual(res.data['outstanding'], '3000.00')
        self.assertEqual(compulsory['scope'], 'ALL')
