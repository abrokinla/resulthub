from django.db.models import Q

from .models import ClassGroup, ClassSubject


def teacher_class_ids(user):
    """Classes a teacher is responsible for (class teacher or subject teacher)."""
    if not user or not user.is_authenticated or user.role != 'TEACHER' or not user.school_id:
        return []
    class_teacher_ids = set(
        ClassGroup.objects.filter(
            school_id=user.school_id, class_teacher=user
        ).values_list('id', flat=True)
    )
    subject_class_ids = set(
        ClassSubject.objects.filter(
            teacher=user, class_group__school_id=user.school_id
        ).values_list('class_group_id', flat=True)
    )
    return list(class_teacher_ids | subject_class_ids)


def is_class_teacher(user, class_group):
    return bool(
        user and user.is_authenticated and user.role == 'TEACHER'
        and class_group and class_group.class_teacher_id == user.id
    )


def can_manage_class_subject(user, class_subject):
    """Who can manage curriculum/questions/scores for a class-subject."""
    if not user or not user.is_authenticated or not class_subject:
        return False
    if user.role == 'ADMIN':
        return True
    if user.role == 'STAFF':
        return 'academics' in (user.permissions or []) or 'questionbank' in (user.permissions or []) or 'results' in (user.permissions or [])
    if user.role == 'TEACHER':
        return class_subject.teacher_id == user.id or class_subject.class_group.class_teacher_id == user.id
    return False


def can_enter_scores(user, class_subject):
    """Score entry rules by section."""
    if not user or not user.is_authenticated or not class_subject:
        return False
    if user.role == 'ADMIN':
        return True
    if user.role == 'STAFF':
        return 'results' in (user.permissions or [])
    if user.role != 'TEACHER':
        return False
    class_group = class_subject.class_group
    if class_group.is_secondary:
        return class_subject.teacher_id == user.id
    return class_group.class_teacher_id == user.id


def student_class_ids_for_user(user):
    if not user or not user.is_authenticated or not user.school_id:
        return []
    if user.role == 'ADMIN' or user.role == 'STAFF':
        return None
    if user.role == 'TEACHER':
        return teacher_class_ids(user)
    if user.role == 'STUDENT':
        profile = getattr(user, 'student_profile', None)
        return [profile.class_group_id] if profile else []
    return []


def filter_students_for_user(qs, user):
    ids = student_class_ids_for_user(user)
    if ids is None:
        return qs
    if user.role == 'STUDENT':
        profile = getattr(user, 'student_profile', None)
        return qs.filter(pk=profile.pk) if profile else qs.none()
    return qs.filter(class_group_id__in=ids)
