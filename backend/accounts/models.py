import uuid
from django.db import models
from django.contrib.auth.hashers import make_password, check_password


class User(models.Model):
    ROLE_CHOICES = [
        ('ADMIN', 'Admin'),
        ('STAFF', 'Staff'),
        ('TEACHER', 'Teacher'),
        ('STUDENT', 'Student'),
    ]
    MODULE_CHOICES = [
        ('students', 'Students'),
        ('academics', 'Classes & Subjects'),
        ('attendance', 'Attendance'),
        ('results', 'Results'),
        ('finance', 'Finance'),
        ('questionbank', 'Question Bank'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='users',
        null=True, blank=True,
    )
    name = models.CharField(max_length=255)
    email = models.EmailField(null=True, blank=True, unique=True)
    phone = models.CharField(max_length=32, null=True, blank=True, unique=True)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='STAFF')
    permissions = models.JSONField(default=list, blank=True)
    password = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    def __str__(self):
        return f'{self.name} ({self.role})'

    @property
    def is_authenticated(self):
        return True

    @property
    def is_anonymous(self):
        return False

    def set_password(self, raw_password):
        self.password = make_password(raw_password)

    def check_password(self, raw_password):
        return check_password(raw_password, self.password)

    def has_module(self, module):
        if self.role == 'ADMIN':
            return True
        if self.role == 'STAFF':
            return module in (self.permissions or [])
        return False
