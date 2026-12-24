import math

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from academics.access import can_enter_scores
from academics.models import ClassGroup, ClassSubject, Student, StudentSubject
from accounts.permissions import has_module
from schools.models import Term
from .models import Score


def _can_view_subject_scores(user, class_subject):
    if user.role == 'ADMIN':
        return True
    if user.role == 'STAFF':
        return has_module(user, 'results')
    if user.role == 'TEACHER':
        cg = class_subject.class_group
        return class_subject.teacher_id == user.id or cg.class_teacher_id == user.id
    return False


def _components(score):
    return score.ca1, score.ca2, score.exam


def _total_of(ca1, ca2, exam):
    values = [v for v in (ca1, ca2, exam) if v is not None]
    if not values:
        return None
    return round(sum(values), 2)


def _roster(class_subject):
    class_group = class_subject.class_group
    qs = Student.objects.filter(
        school_id=class_group.school_id,
        class_group=class_group,
        status='ACTIVE',
    ).order_by('last_name', 'first_name')
    if class_group.is_secondary:
        enrolled_ids = class_subject.enrollments.filter(
            student__status='ACTIVE'
        ).values_list('student_id', flat=True)
        qs = qs.filter(id__in=enrolled_ids)
    return list(qs)


def _config_for(class_subject):
    return class_subject.class_group.school.config


class ScoreSheetView(APIView):
    def get(self, request):
        class_subject_id = request.query_params.get('class_subject')
        term_id = request.query_params.get('term')
        if not class_subject_id or not term_id:
            return Response(
                {'error': 'class_subject and term are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not request.user.school_id:
            return Response({'error': 'No school associated.'}, status=status.HTTP_400_BAD_REQUEST)
        class_subject = get_object_or_404(
            ClassSubject.objects.select_related(
                'class_group__school__config', 'class_group__class_teacher', 'subject', 'teacher'
            ),
            pk=class_subject_id,
            class_group__school_id=request.user.school_id,
        )
        if not _can_view_subject_scores(request.user, class_subject):
            return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        term = get_object_or_404(Term, pk=term_id, school_id=request.user.school_id)
        config = _config_for(class_subject)
        students = _roster(class_subject)
        scores = {
            str(s.student_id): s
            for s in Score.objects.filter(
                class_subject=class_subject, term=term,
                student_id__in=[st.id for st in students],
            )
        }
        rows = []
        for student in students:
            score = scores.get(str(student.id))
            ca1 = score.ca1 if score else None
            ca2 = score.ca2 if score else None
            exam = score.exam if score else None
            total = _total_of(ca1, ca2, exam)
            rows.append({
                'student_id': str(student.id),
                'student_name': student.full_name,
                'reg_number': student.reg_number,
                'ca1': ca1,
                'ca2': ca2,
                'exam': exam,
                'total': total,
                'grade': config.grade_for(total),
            })
        return Response({
            'class_subject': {
                'id': str(class_subject.id),
                'subject_name': class_subject.subject.name,
                'class_name': class_subject.class_group.name,
                'section': class_subject.class_group.section,
                'is_secondary': class_subject.class_group.is_secondary,
                'teacher_name': class_subject.teacher.name if class_subject.teacher else None,
            },
            'term': {
                'id': str(term.id),
                'name': term.name,
                'academic_year': term.academic_year,
            },
            'max_scores': {
                'ca1': config.ca1_max,
                'ca2': config.ca2_max,
                'exam': config.exam_max,
                'total': config.total_max,
            },
            'rows': rows,
        })


def _parse_score(value, maximum, label):
    if value is None or value == '':
        return None, None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None, f'{label} must be a number.'
    if not math.isfinite(number):
        return None, f'{label} must be a valid number.'
    if number < 0 or number > maximum + 1e-6:
        return None, f'{label} must be between 0 and {maximum:g}.'
    return round(number, 2), None


@api_view(['PUT', 'POST'])
@permission_classes([IsAuthenticated])
def bulk_scores(request):
    if not request.user.school_id:
        return Response({'error': 'No school associated.'}, status=status.HTTP_400_BAD_REQUEST)
    class_subject_id = request.data.get('class_subject') or request.data.get('class_subject_id')
    term_id = request.data.get('term') or request.data.get('term_id')
    rows = request.data.get('rows')
    if not class_subject_id or not term_id or not isinstance(rows, list):
        return Response(
            {'error': 'class_subject, term and rows are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    class_subject = get_object_or_404(
        ClassSubject.objects.select_related(
            'class_group__school__config', 'class_group__class_teacher'
        ),
        pk=class_subject_id,
        class_group__school_id=request.user.school_id,
    )
    term = get_object_or_404(Term, pk=term_id, school_id=request.user.school_id)
    if not can_enter_scores(request.user, class_subject):
        return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
    config = _config_for(class_subject)
    students = {str(s.id): s for s in _roster(class_subject)}

    cleaned = []
    for idx, row in enumerate(rows):
        if not isinstance(row, dict):
            return Response({'error': f'Row {idx + 1} is invalid.'}, status=status.HTTP_400_BAD_REQUEST)
        student_id = str(row.get('student_id', ''))
        student = students.get(student_id)
        if not student:
            return Response(
                {'error': f'Student {student_id} is not eligible for this subject.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        ca1, err = _parse_score(row.get('ca1'), config.ca1_max, 'CA1')
        if err:
            return Response({'error': f'{student.full_name}: {err}'}, status=status.HTTP_400_BAD_REQUEST)
        ca2, err = _parse_score(row.get('ca2'), config.ca2_max, 'CA2')
        if err:
            return Response({'error': f'{student.full_name}: {err}'}, status=status.HTTP_400_BAD_REQUEST)
        exam, err = _parse_score(row.get('exam'), config.exam_max, 'Exam')
        if err:
            return Response({'error': f'{student.full_name}: {err}'}, status=status.HTTP_400_BAD_REQUEST)
        cleaned.append((student, ca1, ca2, exam))

    with transaction.atomic():
        for student, ca1, ca2, exam in cleaned:
            Score.objects.update_or_create(
                student=student,
                class_subject=class_subject,
                term=term,
                defaults={
                    'ca1': ca1,
                    'ca2': ca2,
                    'exam': exam,
                    'updated_by': request.user,
                },
            )
    return Response({'updated': len(cleaned)})


def build_class_results(class_group, term, only_student=None):
    config = class_group.school.config
    students = list(
        Student.objects.filter(
            school_id=class_group.school_id,
            class_group=class_group,
            status='ACTIVE',
        ).order_by('last_name', 'first_name')
    )
    subjects = list(
        ClassSubject.objects.filter(class_group=class_group)
        .select_related('subject')
        .order_by('subject__name')
    )
    enrolled_by_student = None
    if class_group.is_secondary:
        enrolled_by_student = {}
        for student_id, class_subject_id in StudentSubject.objects.filter(
            class_subject__class_group=class_group,
            student__in=students,
        ).values_list('student_id', 'class_subject_id'):
            enrolled_by_student.setdefault(student_id, set()).add(class_subject_id)
    score_map = {}
    scores_qs = Score.objects.filter(
        term=term,
        class_subject__class_group=class_group,
        student__in=students,
    )
    for score in scores_qs:
        score_map[(score.student_id, score.class_subject_id)] = score

    computed = {}
    for student in students:
        allowed_ids = (
            enrolled_by_student.get(student.id, set())
            if enrolled_by_student is not None
            else None
        )
        subject_rows = []
        totals = []
        for cs in subjects:
            if allowed_ids is not None and cs.id not in allowed_ids:
                continue
            score = score_map.get((student.id, cs.id))
            if score:
                ca1, ca2, exam = _components(score)
                total = _total_of(ca1, ca2, exam)
            else:
                ca1 = ca2 = exam = total = None
            if total is not None:
                totals.append(total)
            subject_rows.append({
                'class_subject_id': str(cs.id),
                'subject_id': str(cs.subject_id),
                'subject_name': cs.subject.name,
                'ca1': ca1,
                'ca2': ca2,
                'exam': exam,
                'total': total,
                'grade': config.grade_for(total),
            })
        total_score = round(sum(totals), 2) if totals else None
        average = round(sum(totals) / len(totals), 2) if totals else None
        computed[str(student.id)] = {
            'student_id': str(student.id),
            'name': student.full_name,
            'reg_number': student.reg_number,
            'subjects': subject_rows,
            'total_score': total_score,
            'average': average,
            'position': None,
            'grade': config.grade_for(average),
        }

    ranked = [c for c in computed.values() if c['average'] is not None]
    ranked.sort(key=lambda c: (-c['average'], c['name']))
    last_avg = None
    last_pos = 0
    for index, entry in enumerate(ranked, start=1):
        if last_avg is not None and abs(entry['average'] - last_avg) < 1e-9:
            entry['position'] = last_pos
        else:
            entry['position'] = index
            last_avg = entry['average']
            last_pos = index

    result_students = list(computed.values())
    if only_student:
        result_students = [c for c in result_students if c['student_id'] == str(only_student.id)]
    return {
        'class_group': {
            'id': str(class_group.id),
            'name': class_group.name,
            'section': class_group.section,
        },
        'term': {
            'id': str(term.id),
            'name': term.name,
            'academic_year': term.academic_year,
        },
        'subjects': [
            {'id': str(cs.id), 'subject_id': str(cs.subject_id), 'name': cs.subject.name}
            for cs in subjects
        ],
        'students': result_students,
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def class_results(request):
    class_group_id = request.query_params.get('class_group')
    term_id = request.query_params.get('term')
    if not class_group_id or not term_id:
        return Response(
            {'error': 'class_group and term are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not request.user.school_id:
        return Response({'error': 'No school associated.'}, status=status.HTTP_400_BAD_REQUEST)
    class_group = get_object_or_404(
        ClassGroup.objects.select_related('school__config', 'class_teacher'),
        pk=class_group_id,
        school_id=request.user.school_id,
    )
    term = get_object_or_404(Term, pk=term_id, school_id=request.user.school_id)
    user = request.user
    allowed = False
    if user.role == 'ADMIN':
        allowed = True
    elif user.role == 'STAFF':
        allowed = has_module(user, 'results')
    elif user.role == 'TEACHER':
        allowed = class_group.class_teacher_id == user.id
    elif user.role == 'STUDENT':
        profile = getattr(user, 'student_profile', None)
        if profile and profile.class_group_id == class_group.id:
            return Response(build_class_results(class_group, term, only_student=profile))
    if not allowed:
        return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
    return Response(build_class_results(class_group, term))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def my_result(request):
    if request.user.role != 'STUDENT':
        return Response({'error': 'Only students can use this endpoint.'}, status=status.HTTP_403_FORBIDDEN)
    profile = getattr(request.user, 'student_profile', None)
    if not profile:
        return Response({'error': 'Student profile not found.'}, status=status.HTTP_404_NOT_FOUND)
    if profile.status != 'ACTIVE':
        return Response({'error': 'Your student account is inactive.'}, status=status.HTTP_403_FORBIDDEN)
    term_id = request.query_params.get('term')
    if term_id:
        term = get_object_or_404(Term, pk=term_id, school_id=request.user.school_id)
    else:
        term = Term.objects.filter(school_id=request.user.school_id, is_current=True).first()
        if not term:
            return Response({'error': 'No current term set.'}, status=status.HTTP_404_NOT_FOUND)
    return Response(build_class_results(profile.class_group, term, only_student=profile))
