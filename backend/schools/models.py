import uuid
from django.db import models

from core.utils import term_meta

DEFAULT_RATING_SCALE = [
    {'grade': 'A', 'min': 70, 'max': 100, 'remark': 'Excellent'},
    {'grade': 'B', 'min': 60, 'max': 69, 'remark': 'Very Good'},
    {'grade': 'C', 'min': 50, 'max': 59, 'remark': 'Good'},
    {'grade': 'D', 'min': 45, 'max': 49, 'remark': 'Fair'},
    {'grade': 'E', 'min': 40, 'max': 44, 'remark': 'Pass'},
    {'grade': 'F', 'min': 0, 'max': 39, 'remark': 'Fail'},
]


class School(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=120, unique=True)
    code = models.CharField(max_length=20, unique=True)
    email = models.EmailField()
    phone = models.CharField(max_length=32, blank=True, default='')
    address = models.TextField(blank=True, default='')
    logo_url = models.URLField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class SchoolConfig(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.OneToOneField(
        School, on_delete=models.CASCADE, related_name='config',
    )
    ca1_max = models.FloatField(default=20)
    ca2_max = models.FloatField(default=20)
    exam_max = models.FloatField(default=60)
    pass_threshold = models.FloatField(default=40)
    distinction_threshold = models.FloatField(default=70)
    rating_scale = models.JSONField(default=list)
    next_student_number = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'Config for {self.school.name}'

    @property
    def total_max(self):
        return self.ca1_max + self.ca2_max + self.exam_max

    def grade_for(self, total):
        if total is None:
            return None
        for entry in self.rating_scale or DEFAULT_RATING_SCALE:
            try:
                low = float(entry.get('min', 0))
                high = float(entry.get('max', 100))
            except (TypeError, ValueError):
                continue
            if low <= total <= high:
                return entry.get('grade')
        return None


class Term(models.Model):
    NAME_CHOICES = [
        ('FIRST', 'First Term'),
        ('SECOND', 'Second Term'),
        ('THIRD', 'Third Term'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        School, on_delete=models.CASCADE, related_name='terms',
    )
    name = models.CharField(max_length=10, choices=NAME_CHOICES)
    academic_year = models.CharField(max_length=20)
    start_date = models.DateField()
    end_date = models.DateField()
    is_current = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-start_date']
        constraints = [
            models.UniqueConstraint(
                fields=['school', 'name', 'academic_year'],
                name='unique_term_per_school_year',
            ),
        ]

    def __str__(self):
        return f'{self.get_name_display()} — {self.academic_year}'

    @property
    def meta(self):
        return term_meta(self.start_date, self.end_date)
