from django.db import transaction
from django.utils import timezone

from accounts.models import User
from core.utils import generate_password
from schools.models import SchoolConfig
from .models import ClassSubject, Student, StudentSubject


def generate_reg_number(school):
    """Generate and reserve the next registration number for a school."""
    config = SchoolConfig.objects.select_for_update().get(school=school)
    year = timezone.localtime().year
    for _ in range(100000):
        number = config.next_student_number
        candidate = f'{school.code}/{year}/{number:04d}'
        config.next_student_number = number + 1
        if not Student.objects.filter(reg_number=candidate).exists():
            break
    else:
        raise ValueError('Unable to allocate a registration number.')
    config.save(update_fields=['next_student_number', 'updated_at'])
    return candidate


def ensure_student_user(student, password=None):
    if student.user_id:
        changed_fields = []
        full_name = student.full_name
        active = student.status == 'ACTIVE'
        if student.user.name != full_name:
            student.user.name = full_name
            changed_fields.append('name')
        if student.user.is_active != active:
            student.user.is_active = active
            changed_fields.append('is_active')
        if password:
            student.user.set_password(password)
            changed_fields.append('password')
        if changed_fields:
            changed_fields.append('updated_at')
            student.user.save(update_fields=changed_fields)
        return student.user, None
    raw_password = password or generate_password()
    user = User(
        school_id=student.school_id,
        name=student.full_name,
        role='STUDENT',
        is_active=student.status == 'ACTIVE',
    )
    user.set_password(raw_password)
    user.save()
    student.user = user
    student.save(update_fields=['user', 'updated_at'])
    return user, raw_password


def enroll_student_in_class_subjects(student):
    if student.status != 'ACTIVE':
        return
    class_subject_ids = list(
        ClassSubject.objects.filter(class_group_id=student.class_group_id)
        .values_list('id', flat=True)
    )
    if not class_subject_ids:
        return
    existing = set(
        StudentSubject.objects.filter(student=student).values_list('class_subject_id', flat=True)
    )
    missing = [
        StudentSubject(student=student, class_subject_id=cs_id)
        for cs_id in class_subject_ids
        if cs_id not in existing
    ]
    if missing:
        StudentSubject.objects.bulk_create(missing, ignore_conflicts=True)


def sync_student_enrollments(student):
    valid_ids = []
    if student.status == 'ACTIVE':
        valid_ids = list(
            ClassSubject.objects.filter(class_group_id=student.class_group_id)
            .values_list('id', flat=True)
        )
    existing_qs = StudentSubject.objects.filter(student=student)
    if valid_ids:
        existing_qs.exclude(class_subject_id__in=valid_ids).delete()
    else:
        existing_qs.delete()
        return
    existing = set(
        StudentSubject.objects.filter(student=student).values_list('class_subject_id', flat=True)
    )
    missing = [
        StudentSubject(student=student, class_subject_id=cs_id)
        for cs_id in valid_ids
        if cs_id not in existing
    ]
    if missing:
        StudentSubject.objects.bulk_create(missing, ignore_conflicts=True)


def enroll_class_students_in_subject(class_subject):
    students = list(
        Student.objects.filter(
            class_group_id=class_subject.class_group_id, status='ACTIVE'
        )
    )
    assignments = [
        StudentSubject(student=student, class_subject=class_subject)
        for student in students
    ]
    if assignments:
        StudentSubject.objects.bulk_create(assignments, ignore_conflicts=True)


@transaction.atomic
def create_student(school, class_group, data, password=None):
    reg_number = generate_reg_number(school)
    raw_password = password or generate_password()
    status = data.get('status') or 'ACTIVE'
    user = User(
        school=school,
        name=f"{data['first_name']} {data['last_name']}".strip(),
        role='STUDENT',
        is_active=status == 'ACTIVE',
    )
    user.set_password(raw_password)
    user.save()
    student = Student.objects.create(
        school=school,
        class_group=class_group,
        first_name=data['first_name'].strip(),
        last_name=data['last_name'].strip(),
        reg_number=reg_number,
        parent_phone=data['parent_phone'],
        parent_name=(data.get('parent_name') or '').strip(),
        status=status,
        user=user,
    )
    enroll_student_in_class_subjects(student)
    return student, raw_password
