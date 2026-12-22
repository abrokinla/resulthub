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
        if password:
            student.user.set_password(password)
            student.user.save(update_fields=['password', 'updated_at'])
        return student.user, None
    raw_password = password or generate_password()
    user = User(
        school_id=student.school_id,
        name=student.full_name,
        role='STUDENT',
    )
    user.set_password(raw_password)
    user.save()
    student.user = user
    student.save(update_fields=['user', 'updated_at'])
    return user, raw_password


def enroll_student_in_class_subjects(student):
    class_subject_ids = list(
        ClassSubject.objects.filter(class_group_id=student.class_group_id)
        .values_list('id', flat=True)
    )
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
    valid_ids = list(
        ClassSubject.objects.filter(class_group_id=student.class_group_id)
        .values_list('id', flat=True)
    )
    StudentSubject.objects.filter(student=student).exclude(
        class_subject_id__in=valid_ids
    ).delete()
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
    students = list(Student.objects.filter(class_group_id=class_subject.class_group_id))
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
    user = User(school=school, name=f"{data['first_name']} {data['last_name']}".strip(), role='STUDENT')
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
        status=data.get('status') or 'ACTIVE',
        user=user,
    )
    enroll_student_in_class_subjects(student)
    return student, raw_password
