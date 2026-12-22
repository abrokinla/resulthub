import uuid
from django.db import models


class ClassGroup(models.Model):
    SECTION_CHOICES = [
        ('NURSERY', 'Nursery'),
        ('PRIMARY', 'Primary'),
        ('JUNIOR_SECONDARY', 'Junior Secondary'),
        ('SENIOR_SECONDARY', 'Senior Secondary'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='classes',
    )
    name = models.CharField(max_length=100)
    section = models.CharField(max_length=32, choices=SECTION_CHOICES)
    order = models.PositiveIntegerField(default=0)
    class_teacher = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='class_teacher_of',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['order', 'name']
        constraints = [
            models.UniqueConstraint(
                fields=['school', 'name'], name='unique_class_name_per_school',
            ),
        ]

    def __str__(self):
        return self.name

    @property
    def is_secondary(self):
        return self.section in ('JUNIOR_SECONDARY', 'SENIOR_SECONDARY')


class Subject(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='subjects',
    )
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=30, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                fields=['school', 'name'], name='unique_subject_name_per_school',
            ),
        ]

    def __str__(self):
        return self.name


class ClassSubject(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    class_group = models.ForeignKey(
        ClassGroup, on_delete=models.CASCADE, related_name='class_subjects',
    )
    subject = models.ForeignKey(
        Subject, on_delete=models.CASCADE, related_name='class_subjects',
    )
    teacher = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='subject_assignments',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['class_group__order', 'subject__name']
        constraints = [
            models.UniqueConstraint(
                fields=['class_group', 'subject'],
                name='unique_subject_per_class',
            ),
        ]

    def __str__(self):
        return f'{self.class_group.name} — {self.subject.name}'


class Student(models.Model):
    STATUS_CHOICES = [
        ('ACTIVE', 'Active'),
        ('INACTIVE', 'Inactive'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='students',
    )
    class_group = models.ForeignKey(
        ClassGroup, on_delete=models.CASCADE, related_name='students',
    )
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    reg_number = models.CharField(max_length=64, unique=True)
    parent_phone = models.CharField(max_length=32)
    parent_name = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='ACTIVE')
    user = models.OneToOneField(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='student_profile',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['last_name', 'first_name']

    def __str__(self):
        return f'{self.first_name} {self.last_name} ({self.reg_number})'

    @property
    def full_name(self):
        return f'{self.first_name} {self.last_name}'


class StudentSubject(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(
        Student, on_delete=models.CASCADE, related_name='subject_enrollments',
    )
    class_subject = models.ForeignKey(
        ClassSubject, on_delete=models.CASCADE, related_name='enrollments',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['student', 'class_subject'],
                name='unique_student_class_subject',
            ),
        ]

    def __str__(self):
        return f'{self.student} → {self.class_subject}'
