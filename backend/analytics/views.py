from django.core.exceptions import ValidationError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from academics.access import teacher_class_ids
from academics.models import ClassGroup, ClassSubject
from schools.models import Term
from .services import (
    build_admin_analytics,
    build_teacher_analytics,
    resolve_term,
    teacher_accessible_subjects,
)


def _safe_get(model, **filters):
    try:
        return model.objects.filter(**filters).first()
    except (ValidationError, ValueError):
        return None


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def admin_analytics(request):
    user = request.user
    if user.role != 'ADMIN':
        return Response(
            {'error': 'Admin access required.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not user.school_id:
        return Response(
            {'error': 'No school associated.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    school = user.school
    term_param = (request.query_params.get('term') or '').strip()
    class_param = (request.query_params.get('class_group') or '').strip()

    term = None
    if term_param:
        term = _safe_get(Term, pk=term_param, school_id=school.id)
        if not term:
            return Response({'error': 'Term not found.'}, status=status.HTTP_404_NOT_FOUND)
    else:
        term = resolve_term(school.id)

    class_filter = None
    if class_param:
        class_filter = _safe_get(ClassGroup, pk=class_param, school_id=school.id)
        if not class_filter:
            return Response({'error': 'Class not found.'}, status=status.HTTP_404_NOT_FOUND)

    payload, _ = build_admin_analytics(school, term, class_filter=class_filter)
    return Response(payload)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def teacher_analytics(request):
    user = request.user
    if user.role != 'TEACHER':
        return Response(
            {'error': 'Teacher access required.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not user.school_id:
        return Response(
            {'error': 'No school associated.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    school = user.school
    term_param = (request.query_params.get('term') or '').strip()
    class_param = (request.query_params.get('class_group') or '').strip()
    subject_param = (request.query_params.get('class_subject') or '').strip()

    term = None
    if term_param:
        term = _safe_get(Term, pk=term_param, school_id=school.id)
        if not term:
            return Response({'error': 'Term not found.'}, status=status.HTTP_404_NOT_FOUND)
    else:
        term = resolve_term(school.id)

    teacher_class_ids_set = set(teacher_class_ids(user))
    class_filter = None
    if class_param:
        class_filter = _safe_get(ClassGroup, pk=class_param, school_id=school.id)
        if not class_filter:
            return Response({'error': 'Class not found.'}, status=status.HTTP_404_NOT_FOUND)
        if class_filter.id not in teacher_class_ids_set:
            return Response(
                {'error': 'You are not assigned to this class.'},
                status=status.HTTP_403_FORBIDDEN,
            )

    accessible_subjects = teacher_accessible_subjects(user)
    accessible_subject_ids = {cs.id for cs in accessible_subjects}
    subject_filter = None
    if subject_param:
        subject_filter = _safe_get(
            ClassSubject,
            pk=subject_param,
            class_group__school_id=school.id,
        )
        if not subject_filter:
            return Response({'error': 'Subject not found.'}, status=status.HTTP_404_NOT_FOUND)
        if subject_filter.id not in accessible_subject_ids:
            return Response(
                {'error': 'You are not assigned to this subject.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        if class_filter and subject_filter.class_group_id != class_filter.id:
            return Response(
                {'error': 'Selected subject does not belong to the selected class.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
    if class_filter is None and subject_filter is not None:
        # Validate the effective class is also one of the teacher's classes.
        if subject_filter.class_group_id not in teacher_class_ids_set:
            return Response(
                {'error': 'You are not assigned to this subject.'},
                status=status.HTTP_403_FORBIDDEN,
            )

    payload = build_teacher_analytics(
        user,
        term,
        class_filter=class_filter,
        subject_filter=subject_filter,
    )
    return Response(payload)
