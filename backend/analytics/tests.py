from datetime import date
from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from academics.models import ClassGroup, ClassSubject, Student, StudentSubject, Subject
from accounts.models import User
from assessment.models import Score
from attendance.models import AttendanceRecord
from finance.models import Discount, FeeItem, Payment
from finance.models import Expense
from questionbank.models import CurriculumWeek
from schools.models import School, SchoolConfig, Term

FIXED_TODAY = date(2026, 1, 14)  # Wednesday, week 2 of the current term


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class AnalyticsAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.school = School.objects.create(
            name='Analytics Academy', slug='analytics-academy', code='ANAL',
            email='admin@analytics.test', phone='08030000100',
        )
        self.config = SchoolConfig.objects.create(school=self.school)

        self.admin = User.objects.create(
            school=self.school, name='Admin User', email='admin@analytics.test',
            phone='08030000101', role='ADMIN',
        )
        self.teacher_primary = User.objects.create(
            school=self.school, name='Primary Teacher', email='primary@analytics.test',
            phone='08030000102', role='TEACHER',
        )
        self.teacher_maths = User.objects.create(
            school=self.school, name='Maths Teacher', email='maths@analytics.test',
            phone='08030000103', role='TEACHER',
        )
        self.teacher_outsider = User.objects.create(
            school=self.school, name='Unassigned Teacher', email='outside@analytics.test',
            phone='08030000104', role='TEACHER',
        )
        self.student_user = User.objects.create(
            school=self.school, name='Student User', email='student@analytics.test',
            phone='08030000105', role='STUDENT',
        )

        self.primary = ClassGroup.objects.create(
            school=self.school, name='Primary 4A', section='PRIMARY', order=1,
            class_teacher=self.teacher_primary,
        )
        self.jss = ClassGroup.objects.create(
            school=self.school, name='JSS 1A', section='JUNIOR_SECONDARY', order=2,
        )
        self.maths = Subject.objects.create(school=self.school, name='Mathematics', code='MTH')
        self.english = Subject.objects.create(school=self.school, name='English Language', code='ENG')

        self.primary_maths = ClassSubject.objects.create(
            class_group=self.primary, subject=self.maths, teacher=self.teacher_primary,
        )
        self.primary_english = ClassSubject.objects.create(
            class_group=self.primary, subject=self.english, teacher=self.teacher_primary,
        )
        self.jss_maths = ClassSubject.objects.create(
            class_group=self.jss, subject=self.maths, teacher=self.teacher_maths,
        )
        self.jss_english = ClassSubject.objects.create(
            class_group=self.jss, subject=self.english, teacher=None,
        )

        self.p1 = Student.objects.create(
            school=self.school, class_group=self.primary, first_name='Ada', last_name='One',
            reg_number='ANAL/0001', parent_phone='+2348030001001',
        )
        self.p2 = Student.objects.create(
            school=self.school, class_group=self.primary, first_name='Bola', last_name='Two',
            reg_number='ANAL/0002', parent_phone='+2348030001002',
        )
        self.s1 = Student.objects.create(
            school=self.school, class_group=self.jss, first_name='Chidi', last_name='Three',
            reg_number='ANAL/0003', parent_phone='+2348030001003',
        )
        self.s2 = Student.objects.create(
            school=self.school, class_group=self.jss, first_name='Dara', last_name='Four',
            reg_number='ANAL/0004', parent_phone='+2348030001004',
        )
        for student, cs_list in [
            (self.s1, [self.jss_maths, self.jss_english]),
            (self.s2, [self.jss_maths, self.jss_english]),
        ]:
            for cs in cs_list:
                StudentSubject.objects.create(student=student, class_subject=cs)

        self.term1 = Term.objects.create(
            school=self.school, name='FIRST', academic_year='2025/2026',
            start_date=date(2025, 9, 1), end_date=date(2025, 11, 21),
            is_current=False,
        )
        self.term2 = Term.objects.create(
            school=self.school, name='SECOND', academic_year='2025/2026',
            start_date=date(2026, 1, 5), end_date=date(2026, 3, 27),
            is_current=True,
        )

        # Term 1 scores for cumulative calculations
        self.make_score(self.p1, self.primary_maths, self.term1, 20, 20, 40)  # 80
        self.make_score(self.p2, self.primary_maths, self.term1, 15, 15, 20)  # 50
        self.make_score(self.s1, self.jss_maths, self.term1, 15, 15, 30)  # 60
        self.make_score(self.s2, self.jss_maths, self.term1, 10, 10, 20)  # 40

        # Term 2 scores
        self.make_score(self.p1, self.primary_maths, self.term2, 15, 16, 42)  # 73
        self.make_score(self.p1, self.primary_english, self.term2, 12, 12, 29)  # 53
        self.make_score(self.p2, self.primary_maths, self.term2, 12, 14, 35)  # 61
        self.make_score(self.s1, self.jss_maths, self.term2, 14, 13, 43)  # 70
        self.make_score(self.s1, self.jss_english, self.term2, 10, 10, 43)  # 63
        self.make_score(self.s2, self.jss_maths, self.term2, 10, 12, 35)  # 57

        # Attendance for Primary on Jan 5 and Jan 6
        AttendanceRecord.objects.create(
            school=self.school, student=self.p1, date=date(2026, 1, 5),
            status='PRESENT', marked_by=self.teacher_primary,
        )
        AttendanceRecord.objects.create(
            school=self.school, student=self.p2, date=date(2026, 1, 5),
            status='PRESENT', marked_by=self.teacher_primary,
        )
        AttendanceRecord.objects.create(
            school=self.school, student=self.p1, date=date(2026, 1, 6),
            status='ABSENT', marked_by=self.teacher_primary,
        )
        AttendanceRecord.objects.create(
            school=self.school, student=self.p2, date=date(2026, 1, 6),
            status='LATE', marked_by=self.teacher_primary,
        )

        # Curriculum
        for number in range(1, 13):
            CurriculumWeek.objects.create(
                term=self.term2, class_subject=self.jss_maths, week_number=number,
                topic=f'JSS topic {number}', is_covered=number == 1,
            )
            CurriculumWeek.objects.create(
                term=self.term2, class_subject=self.primary_maths, week_number=number,
                topic=f'Primary topic {number}', is_covered=number <= 2,
            )

        # Finance term 2
        FeeItem.objects.create(
            school=self.school, term=self.term2, class_group=self.primary,
            kind='TUITION', scope='CLASS', name='Primary Tuition', amount=40000,
        )
        FeeItem.objects.create(
            school=self.school, term=self.term2, class_group=self.jss,
            kind='TUITION', scope='CLASS', name='JSS Tuition', amount=50000,
        )
        FeeItem.objects.create(
            school=self.school, term=self.term2, kind='ADDITIONAL', scope='ALL',
            name='Levy', amount=5000,
        )
        Discount.objects.create(
            school=self.school, term=self.term2, student=self.p1,
            name='Sibling Discount', amount=10000,
        )
        Payment.objects.create(
            school=self.school, term=self.term2, student=self.p1, amount=25000,
            method='CASH', paid_on=date(2026, 1, 5),
        )
        Payment.objects.create(
            school=self.school, term=self.term2, student=self.s1, amount=30000,
            method='CASH', paid_on=date(2026, 1, 13),
        )
        Expense.objects.create(
            school=self.school, term=self.term2, category='Utilities',
            description='Diesel', amount=12000, spent_on=date(2026, 1, 6),
        )
        Expense.objects.create(
            school=self.school, term=self.term2, category='Academics',
            description='Printing', amount=5000, spent_on=date(2026, 1, 14),
        )

    def make_score(self, student, class_subject, term, ca1, ca2, exam):
        return Score.objects.create(
            student=student, class_subject=class_subject, term=term,
            ca1=ca1, ca2=ca2, exam=exam,
        )

    def admin_get(self, query=''):
        self.client.force_authenticate(user=self.admin)
        return self.client.get(f'/api/v1/analytics/admin/{query}')

    @patch('analytics.services.timezone.localdate', return_value=FIXED_TODAY)
    def test_admin_analytics_school_wide_metrics(self, _mock_date):
        res = self.admin_get()
        self.assertEqual(res.status_code, 200, res.data)
        data = res.data
        self.assertEqual(data['term']['id'], str(self.term2.id))
        self.assertIsNone(data['filters']['class_group'])
        self.assertFalse(data['filters']['class_filter_active'])
        self.assertEqual(data['overview']['students'], 4)
        self.assertEqual(data['overview']['classes'], 2)

        finance = data['finance']
        self.assertEqual(finance['expected'], '190000.00')
        self.assertEqual(finance['collected'], '55000.00')
        self.assertEqual(finance['outstanding'], '135000.00')
        self.assertEqual(finance['debtors'], 4)
        self.assertAlmostEqual(finance['collection_rate'], 28.95, places=2)
        self.assertEqual(finance['expenses'], '17000.00')
        self.assertEqual(finance['net_cash'], '38000.00')
        self.assertTrue(finance['expenses_is_school_wide'])
        self.assertTrue(finance['net_cash_is_school_wide'])
        self.assertEqual(finance['expense_categories'][0]['category'], 'Utilities')
        self.assertEqual(finance['expense_categories'][0]['amount'], 12000.0)
        by_class = {entry['class_name']: entry for entry in finance['outstanding_by_class']}
        self.assertEqual(by_class['Primary 4A']['expected'], 80000.0)
        self.assertEqual(by_class['Primary 4A']['collected'], 25000.0)
        self.assertEqual(by_class['Primary 4A']['outstanding'], 55000.0)
        self.assertEqual(by_class['Primary 4A']['debtors'], 2)
        self.assertAlmostEqual(by_class['Primary 4A']['collection_rate'], 31.25)
        self.assertEqual(by_class['JSS 1A']['expected'], 110000.0)
        self.assertEqual(by_class['JSS 1A']['collected'], 30000.0)
        self.assertEqual(by_class['JSS 1A']['outstanding'], 80000.0)
        trend = {entry['week']: entry for entry in finance['trend']}
        self.assertEqual(trend[1]['collected'], 25000.0)
        self.assertEqual(trend[2]['collected'], 30000.0)
        self.assertEqual(trend[1]['expenses'], 12000.0)
        self.assertEqual(trend[2]['expenses'], 5000.0)

        attendance = data['attendance']
        self.assertEqual(attendance['rate'], 75.0)
        self.assertEqual(attendance['present'], 2)
        self.assertEqual(attendance['late'], 1)
        self.assertEqual(attendance['absent'], 1)
        self.assertEqual(attendance['marked'], 4)
        self.assertEqual(attendance['expected'], 32)
        self.assertEqual(attendance['completeness'], 12.5)
        self.assertEqual(attendance['school_days'], 8)
        self.assertEqual(len(attendance['weekly']), 2)
        self.assertEqual(attendance['weekly'][0]['label'], 'W1')
        self.assertEqual(attendance['weekly'][0]['rate'], 75.0)
        self.assertEqual(attendance['weekly'][1]['rate'], None)

        academics = data['academics']
        self.assertEqual(academics['current_average'], 61.88)
        self.assertEqual(academics['cumulative_average'], 59.25)
        self.assertEqual(academics['assessed_students'], 4)
        self.assertEqual(academics['pass_rate'], 100.0)
        self.assertEqual(academics['distinction_rate'], 0.0)
        grades = {entry['grade']: entry['count'] for entry in academics['grade_distribution']}
        self.assertEqual(grades['B'], 3)
        self.assertEqual(grades['C'], 1)
        subjects = {
            (entry['class_name'], entry['subject_name']): entry
            for entry in academics['subjects']
        }
        maths = subjects[('Primary 4A', 'Mathematics')]
        self.assertEqual(maths['average'], 67.0)
        self.assertEqual(maths['assessed'], 2)
        self.assertEqual(maths['completion'], 100.0)
        english = subjects[('Primary 4A', 'English Language')]
        self.assertEqual(english['average'], 53.0)
        self.assertEqual(english['assessed'], 1)
        self.assertEqual(english['expected'], 2)
        self.assertEqual(english['completion'], 50.0)
        trend = {entry['term_id']: entry for entry in academics['term_trend']}
        self.assertEqual(trend[str(self.term1.id)]['average'], 57.5)
        self.assertEqual(trend[str(self.term2.id)]['average'], 61.88)

        curriculum = data['curriculum']
        self.assertEqual(curriculum['covered_weeks'], 3)
        self.assertEqual(curriculum['planned_weeks'], 24)
        self.assertEqual(curriculum['total_weeks'], 12)
        self.assertEqual(curriculum['expected_weeks'], 2)
        self.assertEqual(curriculum['subjects_with_plans'], 2)
        self.assertEqual(curriculum['subjects_in_scope'], 4)
        self.assertEqual(curriculum['coverage'], 12.5)
        self.assertEqual(curriculum['pace_gap'], -1)
        self.assertEqual(curriculum['pace'], 'behind')
        by_subject = {
            (entry['class_name'], entry['subject_name']): entry
            for entry in curriculum['by_subject']
        }
        self.assertEqual(by_subject[('JSS 1A', 'Mathematics')]['coverage'], 8.33)
        self.assertEqual(by_subject[('JSS 1A', 'Mathematics')]['pace'], 'behind')
        self.assertEqual(by_subject[('Primary 4A', 'Mathematics')]['coverage'], 16.67)
        self.assertEqual(by_subject[('Primary 4A', 'Mathematics')]['pace'], 'on_track')
        self.assertEqual(by_subject[('JSS 1A', 'English Language')]['coverage'], None)
        self.assertEqual(len(by_subject[('JSS 1A', 'Mathematics')]['weeks']), 12)

        scorecards = {entry['class_name']: entry for entry in data['class_scorecards']}
        primary_card = scorecards['Primary 4A']
        self.assertEqual(primary_card['students'], 2)
        self.assertEqual(primary_card['attendance_rate'], 75.0)
        self.assertEqual(primary_card['attendance_completeness'], 25.0)
        self.assertEqual(primary_card['average_score'], 62.0)
        self.assertAlmostEqual(primary_card['cumulative_average'], 62.09, places=2)
        self.assertEqual(primary_card['collection_rate'], 31.25)
        self.assertEqual(primary_card['outstanding'], '55000.00')
        self.assertEqual(primary_card['debtors'], 2)
        self.assertEqual(primary_card['curriculum_coverage'], 16.67)
        jss_card = scorecards['JSS 1A']
        self.assertIsNone(jss_card['attendance_rate'])
        self.assertEqual(jss_card['attendance_completeness'], 0.0)
        self.assertEqual(jss_card['average_score'], 61.75)
        self.assertEqual(jss_card['collection_rate'], 27.27)

    @patch('analytics.services.timezone.localdate', return_value=FIXED_TODAY)
    def test_admin_class_filter_keeps_expenses_and_net_cash_school_wide(self, _mock_date):
        res = self.admin_get(f'?term={self.term2.id}&class_group={self.primary.id}')
        self.assertEqual(res.status_code, 200, res.data)
        data = res.data
        self.assertTrue(data['filters']['class_filter_active'])
        self.assertEqual(data['filters']['class_group']['id'], str(self.primary.id))
        self.assertEqual(data['overview']['students'], 2)
        self.assertEqual(data['overview']['classes'], 1)

        finance = data['finance']
        self.assertEqual(finance['scope'], 'Primary 4A')
        self.assertTrue(finance['class_filter_active'])
        self.assertEqual(finance['expected'], '80000.00')
        self.assertEqual(finance['collected'], '25000.00')
        self.assertEqual(finance['outstanding'], '55000.00')
        self.assertEqual(finance['debtors'], 2)
        self.assertEqual(finance['collection_rate'], 31.25)
        # School-wide finance values stay unchanged under a class filter.
        self.assertEqual(finance['expenses'], '17000.00')
        self.assertEqual(finance['net_cash'], '38000.00')
        self.assertEqual(finance['school_income'], '55000.00')
        self.assertEqual(len(finance['outstanding_by_class']), 1)
        self.assertEqual(finance['outstanding_by_class'][0]['class_name'], 'Primary 4A')
        self.assertEqual(
            sum(entry['collected'] for entry in finance['trend']), 25000.0
        )

        attendance = data['attendance']
        self.assertEqual(attendance['rate'], 75.0)
        self.assertEqual(attendance['marked'], 4)
        self.assertEqual(attendance['expected'], 16)
        self.assertEqual(attendance['completeness'], 25.0)

        academics = data['academics']
        self.assertEqual(academics['current_average'], 62.0)
        self.assertAlmostEqual(academics['cumulative_average'], 62.09, places=2)
        self.assertEqual(len(academics['subjects']), 2)
        subjects = {entry['subject_name']: entry for entry in academics['subjects']}
        self.assertEqual(subjects['Mathematics']['average'], 67.0)
        self.assertEqual(subjects['English Language']['average'], 53.0)

        curriculum = data['curriculum']
        self.assertEqual(curriculum['coverage'], 16.67)
        self.assertEqual(curriculum['pace'], 'on_track')
        self.assertEqual(curriculum['covered_weeks'], 2)
        self.assertEqual(curriculum['subjects_in_scope'], 2)
        self.assertEqual(len(curriculum['by_subject']), 2)

        self.assertEqual(len(data['class_scorecards']), 1)
        card = data['class_scorecards'][0]
        self.assertEqual(card['class_name'], 'Primary 4A')
        self.assertEqual(card['collection_rate'], 31.25)
        self.assertEqual(card['attendance_rate'], 75.0)

    def test_admin_analytics_empty_data_and_validation(self):
        # Another school's class cannot be used.
        other = School.objects.create(
            name='Other School', slug='other-school', code='OTHER',
            email='admin@other.test', phone='08030000200',
        )
        other_class = ClassGroup.objects.create(
            school=other, name='Other 1A', section='PRIMARY', order=1,
        )
        self.client.force_authenticate(user=self.admin)
        res = self.client.get(
            f'/api/v1/analytics/admin/?term={self.term2.id}&class_group={other_class.id}'
        )
        self.assertEqual(res.status_code, 404)
        res = self.client.get('/api/v1/analytics/admin/?term=00000000-0000-0000-0000-000000000000')
        self.assertEqual(res.status_code, 404)
        res = self.client.get('/api/v1/analytics/admin/?term=not-a-uuid')
        self.assertEqual(res.status_code, 404)

        empty_school = School.objects.create(
            name='Empty School', slug='empty-school', code='EMPTY',
            email='admin@empty.test', phone='08030000300',
        )
        SchoolConfig.objects.create(school=empty_school)
        empty_admin = User.objects.create(
            school=empty_school, name='Empty Admin', email='empty@empty.test',
            phone='08030000301', role='ADMIN',
        )
        empty_term = Term.objects.create(
            school=empty_school, name='FIRST', academic_year='2025/2026',
            start_date=date(2026, 1, 5), end_date=date(2026, 3, 27), is_current=True,
        )
        self.client.force_authenticate(user=empty_admin)
        with patch('analytics.services.timezone.localdate', return_value=FIXED_TODAY):
            res = self.client.get('/api/v1/analytics/admin/')
        self.assertEqual(res.status_code, 200, res.data)
        data = res.data
        self.assertEqual(data['term']['id'], str(empty_term.id))
        self.assertIsNone(data['finance']['collection_rate'])
        self.assertEqual(data['finance']['collected'], '0.00')
        self.assertEqual(data['finance']['expenses'], '0.00')
        self.assertIsNone(data['attendance']['rate'])
        self.assertIsNone(data['attendance']['completeness'])
        self.assertIsNone(data['academics']['current_average'])
        self.assertIsNone(data['academics']['cumulative_average'])
        self.assertIsNone(data['academics']['pass_rate'])
        self.assertEqual(data['academics']['grade_distribution'], [])
        self.assertIsNone(data['curriculum']['coverage'])
        self.assertEqual(data['curriculum']['by_subject'], [])
        self.assertEqual(data['class_scorecards'], [])

    def test_admin_analytics_requires_admin_role(self):
        for user in (self.teacher_primary, self.student_user):
            self.client.force_authenticate(user=user)
            res = self.client.get('/api/v1/analytics/admin/')
            self.assertEqual(res.status_code, 403)

    @patch('analytics.services.timezone.localdate', return_value=FIXED_TODAY)
    def test_teacher_analytics_scoped_to_assigned_classes_and_subjects(self, _mock_date):
        self.client.force_authenticate(user=self.teacher_primary)
        res = self.client.get('/api/v1/analytics/teacher/')
        self.assertEqual(res.status_code, 200, res.data)
        data = res.data
        self.assertEqual(data['teacher']['id'], str(self.teacher_primary.id))
        self.assertEqual(data['term']['id'], str(self.term2.id))
        self.assertEqual(data['overview']['students'], 2)
        self.assertEqual(data['overview']['assigned_classes'], 1)
        self.assertEqual(data['overview']['assigned_subjects'], 2)
        class_option_ids = [entry['id'] for entry in data['filters']['options']['classes']]
        self.assertEqual(class_option_ids, [str(self.primary.id)])
        subject_ids = {
            entry['id'] for entry in data['filters']['options']['class_subjects']
        }
        self.assertEqual(
            subject_ids, {str(self.primary_maths.id), str(self.primary_english.id)}
        )

        academics = data['academics']
        self.assertEqual(academics['average_score'], 62.0)
        self.assertEqual(academics['assessed_students'], 2)
        self.assertEqual(academics['pass_rate'], 100.0)
        self.assertEqual(academics['distinction_rate'], 0.0)
        self.assertEqual(academics['assessment_completion'], 75.0)
        self.assertEqual(academics['entered_cells'], 3)
        self.assertEqual(academics['expected_cells'], 4)
        subjects = {entry['subject_name']: entry for entry in academics['subjects']}
        self.assertEqual(subjects['Mathematics']['average'], 67.0)
        self.assertEqual(subjects['Mathematics']['completion'], 100.0)
        self.assertEqual(subjects['English Language']['completion'], 50.0)
        trend_entries = academics['term_trend']
        term1_subjects = [
            entry for entry in trend_entries if entry['term_id'] == str(self.term1.id)
        ]
        trend = {entry['term_id']: entry for entry in trend_entries}
        # Term 1 has only Primary Mathematics scores (average 65.0).
        self.assertEqual(term1_subjects[0]['average'], 65.0)
        self.assertEqual(trend[str(self.term2.id)]['average'], 62.0)

        attendance = data['attendance']
        self.assertEqual(attendance['rate'], 75.0)
        self.assertEqual(attendance['completeness'], 25.0)
        self.assertEqual(attendance['marked'], 4)
        self.assertEqual(attendance['expected'], 16)

        curriculum = data['curriculum']
        self.assertEqual(curriculum['coverage'], 16.67)
        self.assertEqual(curriculum['covered_weeks'], 2)
        self.assertEqual(curriculum['pace'], 'on_track')
        self.assertEqual(curriculum['expected_weeks'], 2)

        watch = {entry['reg_number']: entry for entry in data['students_to_watch']}
        self.assertEqual(set(watch.keys()), {'ANAL/0001', 'ANAL/0002'})
        self.assertEqual(watch['ANAL/0001']['attendance_rate'], 50.0)
        self.assertEqual(watch['ANAL/0001']['reasons'], ['Low attendance'])
        self.assertEqual(watch['ANAL/0002']['missing_assessments'], 1)
        self.assertEqual(watch['ANAL/0002']['reasons'], ['1 missing score'])

        # Subject filter narrows all metrics to that subject.
        res = self.client.get(
            f'/api/v1/analytics/teacher/?term={self.term2.id}'
            f'&class_group={self.primary.id}&class_subject={self.primary_maths.id}'
        )
        self.assertEqual(res.status_code, 200, res.data)
        data = res.data
        self.assertTrue(data['filters']['subject_filter_active'])
        self.assertEqual(data['filters']['class_subject']['id'], str(self.primary_maths.id))
        self.assertEqual(data['academics']['average_score'], 67.0)
        self.assertEqual(data['academics']['assessment_completion'], 100.0)
        self.assertEqual(data['academics']['entered_cells'], 2)
        self.assertEqual(data['academics']['expected_cells'], 2)
        self.assertEqual(len(data['academics']['subjects']), 1)
        self.assertEqual(data['curriculum']['coverage'], 16.67)
        watch = {entry['reg_number']: entry for entry in data['students_to_watch']}
        self.assertEqual(set(watch.keys()), {'ANAL/0001'})
        self.assertEqual(watch['ANAL/0001']['reasons'], ['Low attendance'])

    @patch('analytics.services.timezone.localdate', return_value=FIXED_TODAY)
    def test_teacher_analytics_secondary_subject_teacher_scope(self, _mock_date):
        self.client.force_authenticate(user=self.teacher_maths)
        res = self.client.get('/api/v1/analytics/teacher/')
        self.assertEqual(res.status_code, 200, res.data)
        data = res.data
        self.assertEqual(data['overview']['students'], 2)
        self.assertEqual(data['overview']['assigned_classes'], 1)
        self.assertEqual(data['overview']['assigned_subjects'], 1)
        class_ids = [entry['id'] for entry in data['filters']['options']['classes']]
        self.assertEqual(class_ids, [str(self.jss.id)])
        subject_ids = {
            entry['id'] for entry in data['filters']['options']['class_subjects']
        }
        self.assertEqual(subject_ids, {str(self.jss_maths.id)})
        # Maths teacher is not the class teacher, so JSS English is not in scope.
        self.assertNotIn(str(self.jss_english.id), subject_ids)
        self.assertNotIn(str(self.primary_maths.id), subject_ids)

        academics = data['academics']
        self.assertEqual(academics['average_score'], 63.5)
        self.assertEqual(academics['assessment_completion'], 100.0)
        self.assertEqual(academics['entered_cells'], 2)
        self.assertEqual(academics['expected_cells'], 2)
        self.assertEqual(academics['pass_rate'], 100.0)
        self.assertEqual(academics['distinction_rate'], 50.0)
        self.assertEqual(len(academics['subjects']), 1)
        self.assertEqual(academics['subjects'][0]['average'], 63.5)

        attendance = data['attendance']
        self.assertIsNone(attendance['rate'])
        self.assertEqual(attendance['completeness'], 0.0)
        self.assertEqual(attendance['expected'], 16)

        curriculum = data['curriculum']
        self.assertEqual(curriculum['coverage'], 8.33)
        self.assertEqual(curriculum['covered_weeks'], 1)
        self.assertEqual(curriculum['pace'], 'behind')
        self.assertEqual(curriculum['pace_gap'], -1)
        self.assertEqual(curriculum['by_subject'][0]['weeks'][0]['is_covered'], True)
        self.assertEqual(data['students_to_watch'], [])

    @patch('analytics.services.timezone.localdate', return_value=FIXED_TODAY)
    def test_teacher_scoping_errors_and_role_checks(self, _mock_date):
        self.client.force_authenticate(user=self.teacher_maths)
        res = self.client.get(
            f'/api/v1/analytics/teacher/?class_group={self.primary.id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/analytics/teacher/?class_subject={self.primary_maths.id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/analytics/teacher/?class_group={self.primary.id}'
            f'&class_subject={self.jss_maths.id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get(
            f'/api/v1/analytics/teacher/?class_group={self.primary.id}'
            f'&class_subject={self.primary_maths.id}'
        )
        self.assertEqual(res.status_code, 403)
        res = self.client.get('/api/v1/analytics/teacher/?term=not-a-uuid')
        self.assertEqual(res.status_code, 404)
        res = self.client.get(
            '/api/v1/analytics/teacher/?class_subject=00000000-0000-0000-0000-000000000000'
        )
        self.assertEqual(res.status_code, 404)

        self.client.force_authenticate(user=self.teacher_outsider)
        res = self.client.get(
            f'/api/v1/analytics/teacher/?class_group={self.primary.id}'
        )
        self.assertEqual(res.status_code, 403)

        # Mismatched class/subject for a teacher assigned to both is a 400.
        self.jss_extra = ClassSubject.objects.create(
            class_group=self.jss, subject=Subject.objects.create(
                school=self.school, name='Physics', code='PHY'
            ), teacher=self.teacher_primary,
        )
        self.client.force_authenticate(user=self.teacher_primary)
        res = self.client.get(
            f'/api/v1/analytics/teacher/?class_group={self.primary.id}'
            f'&class_subject={self.jss_extra.id}'
        )
        self.assertEqual(res.status_code, 400)

        self.client.force_authenticate(user=self.admin)
        res = self.client.get('/api/v1/analytics/teacher/')
        self.assertEqual(res.status_code, 403)
        self.client.force_authenticate(user=self.student_user)
        res = self.client.get('/api/v1/analytics/teacher/')
        self.assertEqual(res.status_code, 403)
