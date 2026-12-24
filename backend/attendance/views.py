from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from academics.access import is_class_teacher
from academics.models import ClassGroup, Student
from accounts.permissions import has_module
from schools.models import Term
from .models import AttendanceRecord
from .serializers import AttendanceRecordSerializer

VALID_STATUSES = {'PRESENT', 'ABSENT', 'LATE'}


def can_mark_attendance(user, class_group):
    if not user or not user.is_authenticated or not class_group:
        return False
    if user.role == 'ADMIN':
        return True
    if user.role == 'STAFF':
        return has_module(user, 'attendance')
    if user.role == 'TEACHER':
        return is_class_teacher(user, class_group)
    return False


def recent_weekday(day):
    while day.weekday() >= 5:
        day -= timedelta(days=1)
    return day


def schools_due_for_reminder(school, target_date):
    current = Term.objects.filter(school=school, is_current=True).first()
    if current and not (current.start_date <= target_date <= current.end_date):
        return []
    return list(ClassGroup.objects.filter(school=school))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def attendance_for_class(request):
    class_group_id = request.query_params.get('class_group')
    if not class_group_id:
        return Response({'error': 'class_group is required.'}, status=status.HTTP_400_BAD_REQUEST)
    class_group = get_object_or_404(
        ClassGroup, pk=class_group_id, school_id=request.user.school_id
    )
    if not can_mark_attendance(request.user, class_group):
        return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
    date_param = request.query_params.get('date')
    day = parse_date(date_param) if date_param else timezone.localdate()
    if not day:
        return Response({'error': 'Invalid date.'}, status=status.HTTP_400_BAD_REQUEST)
    records = list(AttendanceRecord.objects.filter(
        school_id=request.user.school_id,
        student__class_group=class_group,
        date=day,
    ))
    active_ids = set(
        Student.objects.filter(
            school_id=request.user.school_id,
            class_group=class_group,
            status='ACTIVE',
        ).values_list('id', flat=True)
    )
    marked_ids = {record.student_id for record in records}
    return Response({
        'class_group': class_group.id,
        'class_name': class_group.name,
        'date': day.isoformat(),
        'is_weekday': day.weekday() < 5,
        'marked': bool(active_ids) and active_ids.issubset(marked_ids),
        'records': [
            {'student_id': str(r.student_id), 'status': r.status}
            for r in records
        ],
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mark_attendance(request):
    class_group_id = request.data.get('class_group')
    date_str = request.data.get('date')
    records = request.data.get('records')
    if not class_group_id or not date_str or not isinstance(records, list) or not records:
        return Response(
            {'error': 'class_group, date and records are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    class_group = get_object_or_404(
        ClassGroup, pk=class_group_id, school_id=request.user.school_id
    )
    if not can_mark_attendance(request.user, class_group):
        return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
    day = parse_date(date_str)
    if not day:
        return Response({'error': 'Invalid date.'}, status=status.HTTP_400_BAD_REQUEST)
    if day.weekday() >= 5:
        return Response(
            {'error': 'Attendance can only be marked on weekdays (Monday to Friday).'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if day > timezone.localdate():
        return Response({'error': 'Cannot mark attendance for a future date.'}, status=status.HTTP_400_BAD_REQUEST)

    students = {
        str(s.id): s
        for s in Student.objects.filter(
            school_id=request.user.school_id, class_group=class_group, status='ACTIVE'
        )
    }
    if not students:
        return Response(
            {'error': f'{class_group.name} has no active students to mark.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    cleaned = []
    seen = set()
    for idx, item in enumerate(records):
        if not isinstance(item, dict):
            return Response(
                {'error': f'Row {idx + 1} is invalid.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        student_id = str(item.get('student_id', ''))
        status_value = item.get('status')
        if student_id in seen:
            return Response(
                {'error': f'Student {student_id} is listed more than once.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if student_id not in students:
            return Response(
                {'error': f'Student {student_id} is not active in {class_group.name}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if status_value not in VALID_STATUSES:
            return Response(
                {'error': f'Invalid attendance status: {status_value}'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        seen.add(student_id)
        cleaned.append((students[student_id], status_value))
    missing = [student.full_name for sid, student in students.items() if sid not in seen]
    if missing:
        preview = ', '.join(missing[:3])
        suffix = f' and {len(missing) - 3} more' if len(missing) > 3 else ''
        return Response(
            {'error': f'Mark attendance for every active student before saving. Missing: {preview}{suffix}.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        for student, status_value in cleaned:
            AttendanceRecord.objects.update_or_create(
                student=student,
                date=day,
                defaults={
                    'school_id': request.user.school_id,
                    'status': status_value,
                    'marked_by': request.user,
                },
            )

    saved = AttendanceRecord.objects.filter(
        school_id=request.user.school_id,
        student__class_group=class_group,
        date=day,
    )
    return Response({
        'class_group': class_group.id,
        'date': day.isoformat(),
        'marked': True,
        'records': AttendanceRecordSerializer(saved, many=True).data,
    }, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def attendance_reminders(request):
    user = request.user
    if not user.school_id:
        return Response({'date': None, 'reminders': []})
    target_date = recent_weekday(timezone.localdate())
    current = Term.objects.filter(school_id=user.school_id, is_current=True).first()
    if current and not (current.start_date <= target_date <= current.end_date):
        return Response({'date': target_date.isoformat(), 'reminders': []})

    if user.role == 'TEACHER':
        classes = ClassGroup.objects.filter(
            school_id=user.school_id, class_teacher=user, students__status='ACTIVE'
        ).distinct().order_by('order', 'name')
    elif user.role == 'ADMIN' or (user.role == 'STAFF' and has_module(user, 'attendance')):
        classes = ClassGroup.objects.filter(
            school_id=user.school_id, students__status='ACTIVE'
        ).distinct().order_by('order', 'name')
    else:
        classes = ClassGroup.objects.none()

    classes = list(classes)
    active_by_class = {}
    for class_id, student_id in Student.objects.filter(
        school_id=user.school_id,
        class_group_id__in=[cg.id for cg in classes],
        status='ACTIVE',
    ).values_list('class_group_id', 'id'):
        active_by_class.setdefault(class_id, set()).add(student_id)
    marked_by_class = {}
    for class_id, student_id in AttendanceRecord.objects.filter(
        school_id=user.school_id,
        date=target_date,
        student__class_group_id__in=[cg.id for cg in classes],
    ).values_list('student__class_group_id', 'student_id'):
        marked_by_class.setdefault(class_id, set()).add(student_id)

    reminders = []
    for class_group in classes:
        active_ids = active_by_class.get(class_group.id, set())
        if not active_ids:
            continue
        if active_ids.issubset(marked_by_class.get(class_group.id, set())):
            continue
        reminders.append({
            'class_group_id': str(class_group.id),
            'class_name': class_group.name,
            'date': target_date.isoformat(),
        })
    return Response({'date': target_date.isoformat(), 'reminders': reminders})
