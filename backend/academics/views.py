from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.models import User
from accounts.permissions import HasModuleAccess, is_admin
from core.utils import generate_password
from .access import (
    filter_students_for_user,
    teacher_class_ids,
)
from .models import ClassGroup, ClassSubject, Student, StudentSubject, Subject
from .serializers import (
    ClassGroupSerializer,
    ClassSubjectSerializer,
    StudentSerializer,
    StudentSubjectSerializer,
    SubjectSerializer,
)
from .services import (
    create_student,
    enroll_class_students_in_subject,
    ensure_student_user,
    sync_student_enrollments,
)


def can_manage_students(user):
    if user.role == 'ADMIN':
        return True
    if user.role == 'STAFF':
        return 'students' in (user.permissions or [])
    return False


def can_manage_student(user, student):
    if can_manage_students(user):
        return True
    if user.role == 'TEACHER':
        return student.class_group.class_teacher_id == user.id
    return False


class ClassGroupViewSet(viewsets.ModelViewSet):
    serializer_class = ClassGroupSerializer
    required_module = 'academics'

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasModuleAccess()]

    def get_queryset(self):
        user = self.request.user
        if not user.school_id:
            return ClassGroup.objects.none()
        qs = (
            ClassGroup.objects.filter(school_id=user.school_id)
            .select_related('class_teacher')
            .annotate(
                student_total=Count('students', distinct=True),
                subject_total=Count('class_subjects', distinct=True),
            )
        )
        if user.role == 'TEACHER':
            qs = qs.filter(id__in=teacher_class_ids(user))
        elif user.role == 'STUDENT':
            profile = getattr(user, 'student_profile', None)
            qs = qs.filter(id=profile.class_group_id) if profile else qs.none()
        section = self.request.query_params.get('section')
        if section:
            qs = qs.filter(section=section)
        return qs

    def perform_create(self, serializer):
        serializer.save(school_id=self.request.user.school_id)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        user_ids = list(
            Student.objects.filter(class_group=instance)
            .exclude(user__isnull=True)
            .values_list('user_id', flat=True)
        )
        with transaction.atomic():
            instance.delete()
            if user_ids:
                User.objects.filter(id__in=user_ids, role='STUDENT').delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class SubjectViewSet(viewsets.ModelViewSet):
    serializer_class = SubjectSerializer
    required_module = 'academics'

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasModuleAccess()]

    def get_queryset(self):
        user = self.request.user
        if not user.school_id:
            return Subject.objects.none()
        qs = Subject.objects.filter(school_id=user.school_id)
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(name__icontains=search)
        return qs

    def perform_create(self, serializer):
        serializer.save(school_id=self.request.user.school_id)

    def destroy(self, request, *args, **kwargs):
        subject = self.get_object()
        if ClassSubject.objects.filter(subject=subject).exists():
            return Response(
                {'error': 'This subject is offered in one or more classes. Remove those offerings first.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)


class ClassSubjectViewSet(viewsets.ModelViewSet):
    serializer_class = ClassSubjectSerializer
    required_module = 'academics'

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [HasModuleAccess()]

    def get_queryset(self):
        user = self.request.user
        if not user.school_id:
            return ClassSubject.objects.none()
        qs = (
            ClassSubject.objects.filter(
                class_group__school_id=user.school_id
            )
            .select_related('class_group', 'subject', 'teacher')
            .annotate(enrollment_total=Count('enrollments', distinct=True))
        )
        if user.role == 'TEACHER':
            class_ids = teacher_class_ids(user)
            qs = qs.filter(class_group_id__in=class_ids)
        elif user.role == 'STUDENT':
            profile = getattr(user, 'student_profile', None)
            qs = qs.filter(class_group_id=profile.class_group_id) if profile else qs.none()
        class_group = self.request.query_params.get('class_group')
        if class_group:
            qs = qs.filter(class_group_id=class_group)
        teacher = self.request.query_params.get('teacher')
        if teacher:
            qs = qs.filter(teacher_id=teacher)
        subject = self.request.query_params.get('subject')
        if subject:
            qs = qs.filter(subject_id=subject)
        return qs

    def perform_create(self, serializer):
        instance = serializer.save()
        enroll_class_students_in_subject(instance)

    def perform_update(self, serializer):
        old_class = serializer.instance.class_group_id
        instance = serializer.save()
        if instance.class_group_id != old_class:
            instance.enrollments.all().delete()
            enroll_class_students_in_subject(instance)

    @action(detail=True, methods=['post'], url_path='enroll-all')
    def enroll_all(self, request, pk=None):
        class_subject = self.get_object()
        enroll_class_students_in_subject(class_subject)
        return Response({'status': 'ok'})


class StudentViewSet(viewsets.ModelViewSet):
    serializer_class = StudentSerializer
    required_module = 'students'

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        if self.action in ('create', 'update', 'partial_update', 'destroy', 'reset_password'):
            return [IsAuthenticated()]
        return [HasModuleAccess()]

    def get_queryset(self):
        user = self.request.user
        if not user.school_id:
            return Student.objects.none()
        qs = Student.objects.filter(school_id=user.school_id).select_related(
            'class_group', 'user'
        )
        qs = filter_students_for_user(qs, user)
        class_group = self.request.query_params.get('class_group')
        if class_group:
            qs = qs.filter(class_group_id=class_group)
        section = self.request.query_params.get('section')
        if section:
            qs = qs.filter(class_group__section=section)
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            from django.db.models import Q
            qs = qs.filter(
                Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(reg_number__icontains=search)
                | Q(parent_phone__icontains=search)
            )
        status_filter = self.request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs.order_by('last_name', 'first_name')

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        class_group = serializer.validated_data['class_group']
        user = request.user
        if not (can_manage_students(user) or (user.role == 'TEACHER' and class_group.class_teacher_id == user.id)):
            raise PermissionDenied('You cannot register students in this class.')
        if class_group.school_id != user.school_id:
            raise PermissionDenied('Class does not belong to your school.')
        vd = serializer.validated_data
        password = vd.get('password') or None
        student, initial_password = create_student(
            school=user.school,
            class_group=class_group,
            data={
                'first_name': vd['first_name'],
                'last_name': vd['last_name'],
                'parent_phone': vd['parent_phone'],
                'parent_name': vd.get('parent_name', ''),
                'status': vd.get('status', 'ACTIVE'),
            },
            password=password,
        )
        data = self.get_serializer(student).data
        data['initial_password'] = initial_password
        return Response(data, status=status.HTTP_201_CREATED)

    def _update(self, request, pk, partial=True):
        student = get_object_or_404(self.get_queryset(), pk=pk)
        if not can_manage_student(request.user, student):
            raise PermissionDenied('You cannot modify this student.')
        serializer = self.get_serializer(student, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data
        new_class = vd.get('class_group')
        if new_class and not (can_manage_students(request.user) or new_class.class_teacher_id == request.user.id):
            raise PermissionDenied('You cannot move students to that class.')
        password = vd.pop('password', None)
        old_class_id = student.class_group_id
        old_status = student.status
        for field in ('first_name', 'last_name', 'parent_phone', 'parent_name', 'status', 'class_group'):
            if field in vd:
                setattr(student, field, vd[field])
        student.save()
        if ('class_group' in vd and student.class_group_id != old_class_id) or (
            student.status != old_status
        ):
            sync_student_enrollments(student)
        if password or student.user_id:
            ensure_student_user(student, password or None)
        data = self.get_serializer(student).data
        if password:
            data['initial_password'] = password
        return Response(data)

    def update(self, request, *args, **kwargs):
        return self._update(request, kwargs.get('pk'), partial=False)

    def partial_update(self, request, *args, **kwargs):
        return self._update(request, kwargs.get('pk'), partial=True)

    def destroy(self, request, *args, **kwargs):
        student = get_object_or_404(self.get_queryset(), pk=kwargs.get('pk'))
        if not can_manage_students(request.user) and not is_admin(request.user):
            raise PermissionDenied('Only admins can remove students.')
        linked_user = student.user
        student.delete()
        if linked_user:
            linked_user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='reset-password')
    def reset_password(self, request, pk=None):
        student = get_object_or_404(self.get_queryset(), pk=pk)
        if not can_manage_student(request.user, student):
            raise PermissionDenied('You cannot reset this student password.')
        raw_password = generate_password()
        ensure_student_user(student, raw_password)
        return Response({'initial_password': raw_password})


class StudentSubjectViewSet(viewsets.ModelViewSet):
    serializer_class = StudentSubjectSerializer
    required_module = 'students'

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'create', 'destroy'):
            return [IsAuthenticated()]
        return [HasModuleAccess()]

    def get_queryset(self):
        user = self.request.user
        if not user.school_id:
            return StudentSubject.objects.none()
        qs = StudentSubject.objects.filter(
            student__school_id=user.school_id
        ).select_related('student', 'class_subject__subject', 'class_subject__class_group')
        if user.role == 'TEACHER':
            qs = qs.filter(student__class_group_id__in=teacher_class_ids(user))
        elif user.role == 'STUDENT':
            profile = getattr(user, 'student_profile', None)
            qs = qs.filter(student=profile) if profile else qs.none()
        student = self.request.query_params.get('student')
        if student:
            qs = qs.filter(student_id=student)
        class_subject = self.request.query_params.get('class_subject')
        if class_subject:
            qs = qs.filter(class_subject_id=class_subject)
        class_group = self.request.query_params.get('class_group')
        if class_group:
            qs = qs.filter(class_subject__class_group_id=class_group)
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        student = serializer.validated_data['student']
        if not can_manage_student(request.user, student):
            raise PermissionDenied('You cannot manage enrollments for this student.')
        obj = serializer.save()
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    def destroy(self, request, *args, **kwargs):
        obj = get_object_or_404(self.get_queryset(), pk=kwargs.get('pk'))
        if not can_manage_student(request.user, obj.student) and not can_manage_students(request.user):
            raise PermissionDenied('You cannot manage enrollments for this student.')
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
