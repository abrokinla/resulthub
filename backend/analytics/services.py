from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from academics.access import teacher_class_ids
from academics.models import ClassGroup, ClassSubject, Student, StudentSubject
from assessment.models import Score
from attendance.models import AttendanceRecord
from finance.models import Expense, Payment
from finance.services import ZERO, build_account_rows, money
from questionbank.models import CurriculumWeek
from schools.models import DEFAULT_RATING_SCALE, SchoolConfig, Term

PASS_ATTENDANCE_THRESHOLD = 75.0


def _round(value, digits=2):
    if value is None:
        return None
    return round(float(value), digits)


def _pct(numerator, denominator):
    if not denominator or denominator <= 0:
        return None
    return _round((float(numerator) / float(denominator)) * 100)


def _mean(values):
    values = list(values)
    if not values:
        return None
    return sum(values) / len(values)


def _as_float(value):
    if value is None:
        return 0.0
    if isinstance(value, Decimal):
        return float(value)
    return float(value)


def get_school_config(school):
    config = SchoolConfig.objects.filter(school=school).first()
    if config is None:
        config = SchoolConfig.objects.create(school=school)
    return config


def resolve_term(school_id, term_param=None):
    if term_param:
        return Term.objects.filter(pk=term_param, school_id=school_id).first()
    return (
        Term.objects.filter(school_id=school_id)
        .order_by('-is_current', '-start_date')
        .first()
    )


def term_payload(term):
    if not term:
        return None
    meta = term.meta
    return {
        'id': str(term.id),
        'name': term.name,
        'name_display': term.get_name_display(),
        'academic_year': term.academic_year,
        'start_date': term.start_date.isoformat(),
        'end_date': term.end_date.isoformat(),
        'is_current': term.is_current,
        'total_weeks': meta['total_weeks'],
        'mid_term_date': meta['mid_term_date'],
        'mid_term_week': meta['mid_term_week'],
    }


def term_options(school_id):
    return [
        {
            'id': str(term.id),
            'name': term.name,
            'name_display': term.get_name_display(),
            'academic_year': term.academic_year,
            'is_current': term.is_current,
        }
        for term in Term.objects.filter(school_id=school_id).order_by('-start_date')
    ]


def class_options(school_id, classes=None):
    if classes is None:
        classes = ClassGroup.objects.filter(school_id=school_id).order_by('order', 'name')
    return [
        {
            'id': str(cg.id),
            'name': cg.name,
            'section': cg.section,
        }
        for cg in classes
    ]


def class_payload(class_group):
    if not class_group:
        return None
    return {
        'id': str(class_group.id),
        'name': class_group.name,
        'section': class_group.section,
    }


def elapsed_weeks(term, today=None):
    if not term:
        return 0
    today = today or timezone.localdate()
    total_weeks = term.meta['total_weeks']
    if today < term.start_date:
        return 0
    if today > term.end_date:
        return total_weeks
    return max(1, min(total_weeks, ((today - term.start_date).days // 7) + 1))


def weekday_count(start, end):
    if end < start:
        return 0
    days = (end - start).days + 1
    full_weeks, remainder = divmod(days, 7)
    count = full_weeks * 5
    offset = full_weeks * 7
    for index in range(remainder):
        if (start + timedelta(days=offset + index)).weekday() < 5:
            count += 1
    return count


def _score_total(score):
    if not score:
        return None
    values = [value for value in (score.ca1, score.ca2, score.exam) if value is not None]
    if not values:
        return None
    return round(sum(values), 2)


def _score_complete(score):
    if not score:
        return False
    return score.ca1 is not None and score.ca2 is not None and score.exam is not None


def _grade_order(config):
    scale = config.rating_scale or DEFAULT_RATING_SCALE
    grades = []
    for entry in scale:
        grade = entry.get('grade')
        if grade and grade not in grades:
            grades.append(grade)
    return grades


# ---------------------------------------------------------------------------
# Attendance
# ---------------------------------------------------------------------------

def _week_bounds(term):
    bounds = []
    for week in term.meta['weeks']:
        bounds.append({
            'week': week['number'],
            'label': f"W{week['number']}",
            'start_date': week['start_date'],
            'end_date': week['end_date'],
            'is_midterm': week['is_midterm'],
            '_start': date.fromisoformat(week['start_date']),
            '_end': date.fromisoformat(week['end_date']),
        })
    return bounds


def load_attendance_records(school_id, term, student_ids, today=None):
    today = today or timezone.localdate()
    cutoff = min(today, term.end_date)
    if not student_ids or cutoff < term.start_date:
        return []
    return list(
        AttendanceRecord.objects.filter(
            school_id=school_id,
            student_id__in=list(student_ids),
            date__gte=term.start_date,
            date__lte=cutoff,
        ).values('student_id', 'date', 'status')
    )


def summarize_attendance(term, students, records, today=None):
    today = today or timezone.localdate()
    cutoff = min(today, term.end_date)
    student_ids = {student.id for student in students}
    student_count = len(student_ids)
    scoped_records = [record for record in records if record['student_id'] in student_ids]

    present = sum(1 for record in scoped_records if record['status'] == 'PRESENT')
    late = sum(1 for record in scoped_records if record['status'] == 'LATE')
    absent = sum(1 for record in scoped_records if record['status'] == 'ABSENT')
    marked = len(scoped_records)
    school_days = weekday_count(term.start_date, cutoff) if cutoff >= term.start_date else 0
    expected = student_count * school_days

    weekly = []
    for bounds in _week_bounds(term):
        if bounds['_start'] > cutoff:
            continue
        week_end = min(bounds['_end'], cutoff)
        weekdays = weekday_count(bounds['_start'], week_end)
        expected_week = student_count * weekdays
        week_records = [
            record for record in scoped_records
            if bounds['_start'] <= record['date'] <= week_end
        ]
        week_marked = len(week_records)
        week_present_late = sum(
            1 for record in week_records
            if record['status'] in ('PRESENT', 'LATE')
        )
        weekly.append({
            'week': bounds['week'],
            'label': bounds['label'],
            'start_date': bounds['start_date'],
            'end_date': bounds['end_date'],
            'is_midterm': bounds['is_midterm'],
            'rate': _pct(week_present_late, week_marked) if week_marked else None,
            'completeness': _pct(week_marked, expected_week),
            'marked': week_marked,
            'expected': expected_week,
        })

    return {
        'rate': _pct(present + late, marked) if marked else None,
        'completeness': _pct(marked, expected),
        'present': present,
        'late': late,
        'absent': absent,
        'marked': marked,
        'expected': expected,
        'school_days': school_days,
        'student_count': student_count,
        'weekly': weekly,
    }


def attendance_by_student(records):
    grouped = defaultdict(list)
    for record in records:
        grouped[record['student_id']].append(record)
    result = {}
    for student_id, rows in grouped.items():
        marked = len(rows)
        present_late = sum(
            1 for row in rows if row['status'] in ('PRESENT', 'LATE')
        )
        result[student_id] = {
            'marked': marked,
            'rate': _pct(present_late, marked) if marked else None,
        }
    return result


def empty_attendance():
    return {
        'rate': None,
        'completeness': None,
        'present': 0,
        'late': 0,
        'absent': 0,
        'marked': 0,
        'expected': 0,
        'school_days': 0,
        'student_count': 0,
        'weekly': [],
    }


def build_attendance(school_id, term, class_ids=None, student_scope_ids=None, today=None):
    student_qs = Student.objects.filter(school_id=school_id, status='ACTIVE')
    if class_ids is not None:
        student_qs = student_qs.filter(class_group_id__in=class_ids)
    if student_scope_ids is not None:
        student_qs = student_qs.filter(id__in=student_scope_ids)
    students = list(student_qs.only('id', 'class_group_id'))
    records = load_attendance_records(
        school_id, term, {student.id for student in students}, today=today
    )
    return summarize_attendance(term, students, records, today=today), students, records


# ---------------------------------------------------------------------------
# Finance
# ---------------------------------------------------------------------------

def _bucketize(records, date_key, buckets, target_key):
    for record in records:
        when = record.get(date_key)
        if not when:
            continue
        for bucket in buckets:
            if bucket['_start'] <= when <= bucket['_end']:
                bucket[target_key] += _as_float(record.get('amount'))
                break


def build_finance(school_id, term, class_filter=None):
    if class_filter:
        scoped_rows, _ = build_account_rows(school_id, term.id, class_group=class_filter.id)
        classes = [class_filter]
        payments_trend_qs = Payment.objects.filter(
            school_id=school_id, term=term, student__class_group_id=class_filter.id
        )
    else:
        scoped_rows, _ = build_account_rows(school_id, term.id)
        classes = list(
            ClassGroup.objects.filter(school_id=school_id).order_by('order', 'name')
        )
        payments_trend_qs = Payment.objects.filter(school_id=school_id, term=term)

    expected = sum((row['expected'] for row in scoped_rows), ZERO)
    collected = sum((row['paid'] for row in scoped_rows), ZERO)
    outstanding = sum(
        (row['balance'] for row in scoped_rows if row['balance'] > ZERO), ZERO
    )
    debtors = sum(1 for row in scoped_rows if row['balance'] > ZERO)
    students_with_fees = sum(1 for row in scoped_rows if row['expected'] > ZERO)

    payments_qs = Payment.objects.filter(school_id=school_id, term=term)
    expenses_qs = Expense.objects.filter(school_id=school_id, term=term)
    school_income = payments_qs.aggregate(value=Sum('amount'))['value'] or ZERO
    expenses_total = expenses_qs.aggregate(value=Sum('amount'))['value'] or ZERO
    net_cash = school_income - expenses_total

    trend_payments = list(payments_trend_qs.values('paid_on', 'amount'))
    trend_expenses = list(expenses_qs.values('spent_on', 'amount'))
    buckets = _week_bounds(term)
    for bucket in buckets:
        bucket['collected'] = 0.0
        bucket['expenses'] = 0.0
    _bucketize(trend_payments, 'paid_on', buckets, 'collected')
    _bucketize(trend_expenses, 'spent_on', buckets, 'expenses')
    trend = []
    for bucket in buckets:
        trend.append({
            'week': bucket['week'],
            'label': bucket['label'],
            'start_date': bucket['start_date'],
            'end_date': bucket['end_date'],
            'is_midterm': bucket['is_midterm'],
            'collected': _round(bucket['collected']),
            'expenses': _round(bucket['expenses']),
        })

    rows_by_class = defaultdict(list)
    for row in scoped_rows:
        rows_by_class[row['student'].class_group_id].append(row)
    outstanding_by_class = []
    for class_group in classes:
        class_rows = rows_by_class.get(class_group.id, [])
        class_expected = sum((row['expected'] for row in class_rows), ZERO)
        class_collected = sum((row['paid'] for row in class_rows), ZERO)
        class_outstanding = sum(
            (row['balance'] for row in class_rows if row['balance'] > ZERO), ZERO
        )
        class_debtors = sum(1 for row in class_rows if row['balance'] > ZERO)
        outstanding_by_class.append({
            'class_group': str(class_group.id),
            'class_name': class_group.name,
            'expected': _round(class_expected),
            'collected': _round(class_collected),
            'outstanding': _round(class_outstanding),
            'debtors': class_debtors,
            'collection_rate': _pct(class_collected, class_expected),
        })

    category_totals = defaultdict(lambda: ZERO)
    for expense in expenses_qs.values('category', 'amount'):
        category = (expense['category'] or '').strip() or 'General'
        category_totals[category] += expense['amount']
    expense_categories = [
        {'category': category, 'amount': _round(amount)}
        for category, amount in sorted(
            category_totals.items(), key=lambda item: (-item[1], item[0])
        )
    ]

    return {
        'scope': class_filter.name if class_filter else None,
        'class_filter_active': bool(class_filter),
        'collected': money(collected),
        'expected': money(expected),
        'outstanding': money(outstanding),
        'collection_rate': _pct(collected, expected),
        'debtors': debtors,
        'students_with_fees': students_with_fees,
        'school_income': money(school_income),
        'expenses': money(expenses_total),
        'net_cash': money(net_cash),
        'expenses_is_school_wide': True,
        'net_cash_is_school_wide': True,
        'trend': trend,
        'outstanding_by_class': outstanding_by_class,
        'expense_categories': expense_categories,
        '_class_rows': rows_by_class,
        '_class_collected': {
            entry['class_group']: entry['collected'] for entry in outstanding_by_class
        },
    }


def empty_finance():
    return {
        'scope': None,
        'class_filter_active': False,
        'collected': '0.00',
        'expected': '0.00',
        'outstanding': '0.00',
        'collection_rate': None,
        'debtors': 0,
        'students_with_fees': 0,
        'school_income': '0.00',
        'expenses': '0.00',
        'net_cash': '0.00',
        'expenses_is_school_wide': True,
        'net_cash_is_school_wide': True,
        'trend': [],
        'outstanding_by_class': [],
        'expense_categories': [],
    }


# ---------------------------------------------------------------------------
# Academics
# ---------------------------------------------------------------------------

def _subject_rosters(class_subjects, students):
    by_class = defaultdict(list)
    for student in students:
        by_class[student.class_group_id].append(student)
    enrollments = defaultdict(set)
    secondary_ids = [
        cs.id for cs in class_subjects if cs.class_group.is_secondary
    ]
    if secondary_ids:
        for student_id, class_subject_id in StudentSubject.objects.filter(
            class_subject_id__in=secondary_ids
        ).values_list('student_id', 'class_subject_id'):
            enrollments[class_subject_id].add(student_id)
    rosters = {}
    for class_subject in class_subjects:
        class_students = by_class.get(class_subject.class_group_id, [])
        if class_subject.class_group.is_secondary:
            allowed = enrollments.get(class_subject.id, set())
            rosters[class_subject.id] = [
                student for student in class_students if student.id in allowed
            ]
        else:
            rosters[class_subject.id] = list(class_students)
    return rosters


def collect_term_academics(term, class_subjects, students, config):
    subject_ids = [cs.id for cs in class_subjects]
    student_ids = [student.id for student in students]
    rosters = _subject_rosters(class_subjects, students)
    score_map = {}
    if subject_ids and student_ids:
        for score in Score.objects.filter(
            term=term,
            class_subject_id__in=subject_ids,
            student_id__in=student_ids,
        ):
            score_map[(score.student_id, score.class_subject_id)] = score

    expected_cells = 0
    entered_cells = 0
    student_totals = defaultdict(list)
    scored_subject_counts = defaultdict(int)
    subject_stats = []

    for class_subject in class_subjects:
        roster = rosters.get(class_subject.id, [])
        expected_cells += len(roster)
        totals = []
        complete = 0
        for student in roster:
            score = score_map.get((student.id, class_subject.id))
            if _score_complete(score):
                complete += 1
                entered_cells += 1
            total = _score_total(score)
            if total is not None:
                totals.append(total)
                student_totals[student.id].append(total)
                scored_subject_counts[student.id] += 1
        pass_count = sum(1 for total in totals if total >= config.pass_threshold)
        distinction_count = sum(
            1 for total in totals if total >= config.distinction_threshold
        )
        subject_stats.append({
            'class_subject_id': str(class_subject.id),
            'class_group': str(class_subject.class_group_id),
            'class_name': class_subject.class_group.name,
            'subject_name': class_subject.subject.name,
            'subject_id': str(class_subject.subject_id),
            'average': _round(_mean(totals)),
            'assessed': len(totals),
            'expected': len(roster),
            'entered': complete,
            'completion': _pct(complete, len(roster)),
            'pass_rate': _pct(pass_count, len(totals)) if totals else None,
            'distinction_rate': _pct(distinction_count, len(totals)) if totals else None,
        })

    student_averages = {
        student_id: sum(totals) / len(totals)
        for student_id, totals in student_totals.items()
        if totals
    }
    averages = list(student_averages.values())
    pass_count = sum(1 for avg in averages if avg >= config.pass_threshold)
    distinction_count = sum(
        1 for avg in averages if avg >= config.distinction_threshold
    )

    grade_counts = defaultdict(int)
    for average in averages:
        grade = config.grade_for(average)
        if grade is not None:
            grade_counts[grade] += 1
    grade_distribution = []
    if averages:
        for grade in _grade_order(config):
            grade_distribution.append({
                'grade': grade,
                'count': grade_counts.get(grade, 0),
            })
        for grade, count in grade_counts.items():
            if grade not in _grade_order(config):
                grade_distribution.append({'grade': grade, 'count': count})

    return {
        'overall_average': _round(_mean(averages)),
        'assessed_students': len(averages),
        'pass_rate': _pct(pass_count, len(averages)) if averages else None,
        'distinction_rate': _pct(distinction_count, len(averages)) if averages else None,
        'grade_distribution': grade_distribution,
        'subject_stats': subject_stats,
        'student_totals': dict(student_totals),
        'student_averages': {
            key: _round(value) for key, value in student_averages.items()
        },
        'scored_subject_counts': dict(scored_subject_counts),
        'rosters': rosters,
        'entered_cells': entered_cells,
        'expected_cells': expected_cells,
        'completion': _pct(entered_cells, expected_cells),
    }


def cumulative_academics(selected_term, class_subjects, students, config):
    year_terms = list(
        Term.objects.filter(
            school_id=selected_term.school_id,
            academic_year=selected_term.academic_year,
            start_date__lte=selected_term.start_date,
        ).order_by('start_date')
    )
    merged_totals = defaultdict(list)
    for term in year_terms:
        result = collect_term_academics(term, class_subjects, students, config)
        for student_id, totals in result['student_totals'].items():
            merged_totals[student_id].extend(totals)
    student_averages = {
        student_id: _round(sum(totals) / len(totals))
        for student_id, totals in merged_totals.items()
        if totals
    }
    overall = _round(_mean(student_averages.values()))
    return overall, student_averages


def build_term_trend(school_id, selected_term, class_subjects, students, config):
    terms = list(
        Term.objects.filter(
            school_id=school_id,
            academic_year=selected_term.academic_year,
        ).order_by('start_date')
    )
    trend = []
    for term in terms:
        result = collect_term_academics(term, class_subjects, students, config)
        trend.append({
            'term_id': str(term.id),
            'label': f"{term.get_name_display()} {term.academic_year}",
            'short_label': term.get_name_display(),
            'average': result['overall_average'],
            'assessed': result['assessed_students'],
            'is_selected': term.id == selected_term.id,
        })
    return trend


def empty_academics(config):
    return {
        'current_average': None,
        'cumulative_average': None,
        'pass_rate': None,
        'distinction_rate': None,
        'pass_threshold': config.pass_threshold if config else 40,
        'distinction_threshold': config.distinction_threshold if config else 70,
        'assessed_students': 0,
        'total_max': config.total_max if config else 100,
        'grade_distribution': [],
        'subjects': [],
        'term_trend': [],
    }


# ---------------------------------------------------------------------------
# Curriculum
# ---------------------------------------------------------------------------

def build_curriculum(term, class_subjects, today=None):
    today = today or timezone.localdate()
    total_weeks = term.meta['total_weeks']
    expected_weeks = elapsed_weeks(term, today)
    mid_term_week = term.meta['mid_term_week']
    class_subject_ids = [cs.id for cs in class_subjects]
    weeks_by_subject = defaultdict(list)
    if class_subject_ids:
        for week in CurriculumWeek.objects.filter(
            term=term, class_subject_id__in=class_subject_ids
        ).order_by('week_number'):
            weeks_by_subject[week.class_subject_id].append(week)

    by_subject = []
    total_covered = 0
    total_planned_rows = 0
    subjects_with_plans = 0
    for class_subject in class_subjects:
        rows = weeks_by_subject.get(class_subject.id, [])
        rows_by_number = {row.week_number: row for row in rows}
        planned = len(rows)
        covered = sum(1 for row in rows if row.is_covered)
        has_plan = planned > 0
        if has_plan:
            subjects_with_plans += 1
            total_covered += covered
            total_planned_rows += planned
        coverage = _pct(covered, total_weeks) if has_plan and total_weeks else None
        if not has_plan:
            pace = 'not_planned'
            pace_gap = None
        else:
            pace_gap = covered - expected_weeks
            if covered > expected_weeks:
                pace = 'ahead'
            elif covered == expected_weeks:
                pace = 'on_track'
            else:
                pace = 'behind'
        week_entries = []
        for number in range(1, total_weeks + 1):
            row = rows_by_number.get(number)
            week_entries.append({
                'week_number': number,
                'exists': row is not None,
                'is_covered': bool(row and row.is_covered),
                'topic': row.topic if row else '',
                'is_midterm': number == mid_term_week,
            })
        by_subject.append({
            'class_subject_id': str(class_subject.id),
            'class_group': str(class_subject.class_group_id),
            'class_name': class_subject.class_group.name,
            'subject_name': class_subject.subject.name,
            'covered_weeks': covered,
            'planned_weeks': planned,
            'total_weeks': total_weeks,
            'coverage': coverage,
            'expected_weeks': expected_weeks,
            'pace_gap': pace_gap,
            'pace': pace,
            'weeks': week_entries,
        })

    if subjects_with_plans:
        denominator = subjects_with_plans * total_weeks
        coverage = _pct(total_covered, denominator)
        pace_gap = total_covered - subjects_with_plans * expected_weeks
        if pace_gap > 0:
            pace = 'ahead'
        elif pace_gap == 0:
            pace = 'on_track'
        else:
            pace = 'behind'
    else:
        coverage = None
        pace_gap = None
        pace = 'not_planned'

    return {
        'coverage': coverage,
        'covered_weeks': total_covered,
        'planned_weeks': total_planned_rows,
        'total_weeks': total_weeks,
        'expected_weeks': expected_weeks,
        'pace_gap': pace_gap,
        'pace': pace,
        'subjects_with_plans': subjects_with_plans,
        'subjects_in_scope': len(class_subjects),
        'by_subject': by_subject,
    }


def empty_curriculum():
    return {
        'coverage': None,
        'covered_weeks': 0,
        'planned_weeks': 0,
        'total_weeks': 0,
        'expected_weeks': 0,
        'pace_gap': None,
        'pace': 'not_planned',
        'subjects_with_plans': 0,
        'subjects_in_scope': 0,
        'by_subject': [],
    }


# ---------------------------------------------------------------------------
# Admin analytics
# ---------------------------------------------------------------------------

def _admin_empty(term, class_filter, school, config):
    classes = list(
        ClassGroup.objects.filter(school=school).order_by('order', 'name')
    )
    return {
        'term': term_payload(term) if term else None,
        'filters': {
            'term_id': str(term.id) if term else None,
            'class_group': class_payload(class_filter) if class_filter else None,
            'class_filter_active': bool(class_filter),
            'options': {
                'terms': term_options(school.id),
                'classes': class_options(school.id, classes),
            },
        },
        'overview': {
            'students': 0,
            'classes': len(classes),
            'school_students': Student.objects.filter(
                school=school, status='ACTIVE'
            ).count(),
        },
        'finance': empty_finance(),
        'attendance': empty_attendance(),
        'academics': empty_academics(config),
        'curriculum': empty_curriculum(),
        'class_scorecards': [],
    }


def build_admin_analytics(school, term, class_filter=None, today=None):
    today = today or timezone.localdate()
    config = get_school_config(school)
    if not term:
        return _admin_empty(None, None, school, config), None

    all_classes = list(
        ClassGroup.objects.filter(school=school).order_by('order', 'name')
    )
    if class_filter is None:
        class_scope_ids = [cg.id for cg in all_classes]
        scorecard_classes = all_classes
    else:
        class_scope_ids = [class_filter.id]
        scorecard_classes = [class_filter]

    student_qs = Student.objects.filter(
        school=school, status='ACTIVE', class_group_id__in=class_scope_ids
    ).select_related('class_group')
    students = list(student_qs)

    class_subject_qs = ClassSubject.objects.filter(
        class_group_id__in=class_scope_ids
    ).select_related('class_group__school__config', 'subject', 'class_group').order_by(
        'class_group__order', 'subject__name'
    )
    class_subjects = list(class_subject_qs)

    # Attendance
    attendance, attendance_students, attendance_records = build_attendance(
        school.id, term,
        class_ids=class_scope_ids,
        today=today,
    )
    attendance_students_by_class = defaultdict(list)
    for student in attendance_students:
        attendance_students_by_class[student.class_group_id].append(student)
    attendance_records_by_student = defaultdict(list)
    for record in attendance_records:
        attendance_records_by_student[record['student_id']].append(record)

    # Academics
    current_result = collect_term_academics(term, class_subjects, students, config)
    cumulative_overall, cumulative_student_averages = cumulative_academics(
        term, class_subjects, students, config
    )
    term_trend = build_term_trend(
        school.id, term, class_subjects, students, config
    )
    academics = {
        'current_average': current_result['overall_average'],
        'cumulative_average': cumulative_overall,
        'pass_rate': current_result['pass_rate'],
        'distinction_rate': current_result['distinction_rate'],
        'pass_threshold': config.pass_threshold,
        'distinction_threshold': config.distinction_threshold,
        'assessed_students': current_result['assessed_students'],
        'total_max': config.total_max,
        'grade_distribution': current_result['grade_distribution'],
        'subjects': current_result['subject_stats'],
        'term_trend': term_trend,
    }

    # Curriculum
    curriculum = build_curriculum(term, class_subjects, today=today)

    # Finance
    finance = build_finance(school.id, term, class_filter=class_filter)
    class_rows = finance.pop('_class_rows', {})
    finance.pop('_class_collected', None)

    student_by_id = {student.id: student for student in students}

    # Class scorecards
    scorecard_subject_by_class = defaultdict(list)
    for cs in class_subjects:
        scorecard_subject_by_class[cs.class_group_id].append(cs)
    scorecard_finance_by_class = defaultdict(dict)
    for entry in finance['outstanding_by_class']:
        scorecard_finance_by_class[entry['class_group']] = entry
    # Build full finance details per class from rows, including money strings
    class_finance_details = {}
    for cg in scorecard_classes:
        rows = class_rows.get(cg.id, [])
        expected_total = sum((row['expected'] for row in rows), ZERO)
        collected_total = sum((row['paid'] for row in rows), ZERO)
        outstanding_total = sum(
            (row['balance'] for row in rows if row['balance'] > ZERO), ZERO
        )
        debtors = sum(1 for row in rows if row['balance'] > ZERO)
        class_finance_details[cg.id] = {
            'expected': money(expected_total),
            'collected': money(collected_total),
            'outstanding': money(outstanding_total),
            'debtors': debtors,
            'collection_rate': _pct(collected_total, expected_total),
        }

    scorecards = []
    for class_group in scorecard_classes:
        class_students = attendance_students_by_class.get(class_group.id, [])
        class_student_ids = {st.id for st in class_students}
        class_records = []
        for student_id in class_student_ids:
            class_records.extend(attendance_records_by_student.get(student_id, []))
        class_attendance = summarize_attendance(
            term, class_students, class_records, today=today
        )
        class_current = [
            current_result['student_averages'][student_id]
            for student_id in class_student_ids
            if student_id in current_result['student_averages']
        ]
        class_cumulative = [
            cumulative_student_averages[student_id]
            for student_id in class_student_ids
            if student_id in cumulative_student_averages
        ]
        class_cs = scorecard_subject_by_class.get(class_group.id, [])
        class_cs_curriculum = [
            entry for entry in curriculum['by_subject']
            if entry['class_subject_id'] in {str(cs.id) for cs in class_cs}
        ]
        planned_subjects = [
            entry for entry in class_cs_curriculum if entry['planned_weeks'] > 0
        ]
        if planned_subjects:
            covered = sum(entry['covered_weeks'] for entry in planned_subjects)
            class_coverage = _pct(
                covered, len(planned_subjects) * curriculum['total_weeks']
            )
        else:
            covered = 0
            class_coverage = None
        finance_detail = class_finance_details.get(class_group.id, {
            'expected': '0.00', 'collected': '0.00', 'outstanding': '0.00',
            'debtors': 0, 'collection_rate': None,
        })
        scorecards.append({
            'class_group': str(class_group.id),
            'class_name': class_group.name,
            'section': class_group.section,
            'students': len(class_students),
            'attendance_rate': class_attendance['rate'],
            'attendance_completeness': class_attendance['completeness'],
            'average_score': _round(_mean(class_current)),
            'cumulative_average': _round(_mean(class_cumulative)),
            'collection_rate': finance_detail['collection_rate'],
            'expected': finance_detail['expected'],
            'collected': finance_detail['collected'],
            'outstanding': finance_detail['outstanding'],
            'debtors': finance_detail['debtors'],
            'curriculum_coverage': class_coverage,
            'covered_weeks': covered,
        })

    payload = {
        'term': term_payload(term),
        'filters': {
            'term_id': str(term.id),
            'class_group': class_payload(class_filter) if class_filter else None,
            'class_filter_active': bool(class_filter),
            'options': {
                'terms': term_options(school.id),
                'classes': class_options(school.id, all_classes),
            },
        },
        'overview': {
            'students': len(students),
            'classes': len(class_scope_ids),
            'school_students': Student.objects.filter(
                school=school, status='ACTIVE'
            ).count(),
        },
        'finance': finance,
        'attendance': attendance,
        'academics': academics,
        'curriculum': curriculum,
        'class_scorecards': scorecards,
    }
    return payload, {
        'students': student_by_id,
        'current_averages': current_result['student_averages'],
        'cumulative_averages': cumulative_student_averages,
    }


# ---------------------------------------------------------------------------
# Teacher analytics
# ---------------------------------------------------------------------------

def teacher_accessible_subjects(user, teacher_classes=None):
    if teacher_classes is None:
        class_ids = teacher_class_ids(user)
        teacher_classes = list(
            ClassGroup.objects.filter(id__in=class_ids).select_related(
                'school__config', 'class_teacher'
            ).order_by('order', 'name')
        )
    class_ids = [cg.id for cg in teacher_classes]
    subjects = list(
        ClassSubject.objects.filter(class_group_id__in=class_ids)
        .select_related(
            'class_group__school__config', 'class_group__class_teacher',
            'subject', 'teacher',
        )
        .order_by('class_group__order', 'subject__name')
    )
    accessible = []
    for class_subject in subjects:
        class_group = class_subject.class_group
        if class_subject.teacher_id == user.id:
            accessible.append(class_subject)
        elif (
            class_group.class_teacher_id == user.id
            and class_group.section in ('NURSERY', 'PRIMARY')
        ):
            accessible.append(class_subject)
    return accessible


def build_teacher_analytics(user, term, class_filter=None, subject_filter=None, today=None):
    today = today or timezone.localdate()
    school = user.school
    config = get_school_config(school)

    class_ids = teacher_class_ids(user)
    teacher_classes = list(
        ClassGroup.objects.filter(id__in=class_ids)
        .select_related('school__config', 'class_teacher')
        .order_by('order', 'name')
    )
    accessible_subjects = teacher_accessible_subjects(user, teacher_classes)
    accessible_subject_ids = {cs.id for cs in accessible_subjects}
    teacher_class_ids_set = {cg.id for cg in teacher_classes}

    effective_class = class_filter
    if subject_filter is not None and effective_class is None:
        effective_class = subject_filter.class_group

    if not term:
        return _teacher_empty(
            user, term, effective_class, subject_filter, teacher_classes,
            accessible_subjects, config,
        )

    score_class_ids = (
        [effective_class.id] if effective_class else [cg.id for cg in teacher_classes]
    )
    if subject_filter is not None:
        scoped_subjects = [subject_filter]
        academic_class_ids = [subject_filter.class_group_id]
    elif effective_class is not None:
        scoped_subjects = [
            cs for cs in accessible_subjects
            if cs.class_group_id == effective_class.id
        ]
        academic_class_ids = [effective_class.id]
    else:
        scoped_subjects = accessible_subjects
        academic_class_ids = [cg.id for cg in teacher_classes]

    academic_students = list(
        Student.objects.filter(
            school=school, status='ACTIVE', class_group_id__in=academic_class_ids
        ).select_related('class_group')
    )
    scope_students = list(
        Student.objects.filter(
            school=school, status='ACTIVE', class_group_id__in=score_class_ids
        ).select_related('class_group')
    )

    # Attendance
    attendance, attendance_students, attendance_records = build_attendance(
        school.id, term, class_ids=score_class_ids, today=today
    )
    student_attendance = attendance_by_student(attendance_records)

    # Academics
    current_result = collect_term_academics(
        term, scoped_subjects, academic_students, config
    )
    term_trend = build_term_trend(
        school.id, term, scoped_subjects, academic_students, config
    )
    academics = {
        'average_score': current_result['overall_average'],
        'assessed_students': current_result['assessed_students'],
        'pass_rate': current_result['pass_rate'],
        'distinction_rate': current_result['distinction_rate'],
        'assessment_completion': current_result['completion'],
        'entered_cells': current_result['entered_cells'],
        'expected_cells': current_result['expected_cells'],
        'pass_threshold': config.pass_threshold,
        'distinction_threshold': config.distinction_threshold,
        'grade_distribution': current_result['grade_distribution'],
        'subjects': current_result['subject_stats'],
        'term_trend': term_trend,
    }

    # Curriculum
    curriculum = build_curriculum(term, scoped_subjects, today=today)

    # Students to watch
    rosters = current_result['rosters']
    expected_count_by_student = defaultdict(int)
    for roster in rosters.values():
        for student in roster:
            expected_count_by_student[student.id] += 1
    candidate_ids = set(expected_count_by_student.keys())
    student_by_id = {student.id: student for student in academic_students}
    to_watch = []
    for student_id in candidate_ids:
        student = student_by_id.get(student_id)
        if not student:
            continue
        average = current_result['student_averages'].get(student_id)
        expected_subjects = expected_count_by_student.get(student_id, 0)
        scored_subjects = current_result['scored_subject_counts'].get(student_id, 0)
        missing = max(0, expected_subjects - scored_subjects)
        attendance_rate = student_attendance.get(student_id, {}).get('rate')
        reasons = []
        if average is not None and average < config.pass_threshold:
            reasons.append('Below pass mark')
        if attendance_rate is not None and attendance_rate < PASS_ATTENDANCE_THRESHOLD:
            reasons.append('Low attendance')
        if missing > 0:
            reasons.append(f'{missing} missing score{"s" if missing != 1 else ""}')
        if not reasons:
            continue
        to_watch.append({
            'student_id': str(student.id),
            'name': student.full_name,
            'reg_number': student.reg_number,
            'class_group': str(student.class_group_id),
            'class_name': student.class_group.name,
            'average': average,
            'attendance_rate': attendance_rate,
            'missing_assessments': missing,
            'reasons': reasons,
        })
    to_watch.sort(
        key=lambda item: (
            -(item['average'] if item['average'] is not None else 999),
            item['name'],
        )
    )

    # Subjects options payload (all assigned subjects across classes)
    subject_options = [
        {
            'id': str(cs.id),
            'class_group': str(cs.class_group_id),
            'class_name': cs.class_group.name,
            'subject_id': str(cs.subject_id),
            'subject_name': cs.subject.name,
            'is_class_teacher_scope': (
                cs.class_group.class_teacher_id == user.id
                and cs.class_group.section in ('NURSERY', 'PRIMARY')
            ),
        }
        for cs in accessible_subjects
    ]

    payload = {
        'teacher': {'id': str(user.id), 'name': user.name},
        'term': term_payload(term),
        'filters': {
            'term_id': str(term.id),
            'class_group': class_payload(effective_class) if effective_class else None,
            'class_subject': (
                {
                    'id': str(subject_filter.id),
                    'class_group': str(subject_filter.class_group_id),
                    'class_name': subject_filter.class_group.name,
                    'subject_id': str(subject_filter.subject_id),
                    'subject_name': subject_filter.subject.name,
                }
                if subject_filter is not None else None
            ),
            'class_filter_active': effective_class is not None,
            'subject_filter_active': subject_filter is not None,
            'options': {
                'terms': term_options(school.id),
                'classes': [
                    {
                        'id': str(cg.id),
                        'name': cg.name,
                        'section': cg.section,
                        'is_class_teacher': cg.class_teacher_id == user.id,
                    }
                    for cg in teacher_classes
                ],
                'class_subjects': subject_options,
            },
        },
        'overview': {
            'students': len(scope_students),
            'assigned_classes': len(teacher_classes),
            'assigned_subjects': len(accessible_subjects),
        },
        'academics': academics,
        'attendance': attendance,
        'curriculum': curriculum,
        'students_to_watch': to_watch,
    }
    return payload


def _teacher_empty(
    user, term, effective_class, subject_filter, teacher_classes,
    accessible_subjects, config,
):
    return {
        'teacher': {'id': str(user.id), 'name': user.name},
        'term': term_payload(term) if term else None,
        'filters': {
            'term_id': str(term.id) if term else None,
            'class_group': class_payload(effective_class) if effective_class else None,
            'class_subject': (
                {
                    'id': str(subject_filter.id),
                    'class_group': str(subject_filter.class_group_id),
                    'class_name': subject_filter.class_group.name,
                    'subject_id': str(subject_filter.subject_id),
                    'subject_name': subject_filter.subject.name,
                }
                if subject_filter is not None else None
            ),
            'class_filter_active': effective_class is not None,
            'subject_filter_active': subject_filter is not None,
            'options': {
                'terms': term_options(user.school_id),
                'classes': [
                    {
                        'id': str(cg.id),
                        'name': cg.name,
                        'section': cg.section,
                        'is_class_teacher': cg.class_teacher_id == user.id,
                    }
                    for cg in teacher_classes
                ],
                'class_subjects': [
                    {
                        'id': str(cs.id),
                        'class_group': str(cs.class_group_id),
                        'class_name': cs.class_group.name,
                        'subject_id': str(cs.subject_id),
                        'subject_name': cs.subject.name,
                        'is_class_teacher_scope': (
                            cs.class_group.class_teacher_id == user.id
                            and cs.class_group.section in ('NURSERY', 'PRIMARY')
                        ),
                    }
                    for cs in accessible_subjects
                ],
            },
        },
        'overview': {
            'students': 0,
            'assigned_classes': len(teacher_classes),
            'assigned_subjects': len(accessible_subjects),
        },
        'academics': {
            'average_score': None,
            'assessed_students': 0,
            'pass_rate': None,
            'distinction_rate': None,
            'assessment_completion': None,
            'entered_cells': 0,
            'expected_cells': 0,
            'pass_threshold': config.pass_threshold,
            'distinction_threshold': config.distinction_threshold,
            'grade_distribution': [],
            'subjects': [],
            'term_trend': [],
        },
        'attendance': empty_attendance(),
        'curriculum': empty_curriculum(),
        'students_to_watch': [],
    }
