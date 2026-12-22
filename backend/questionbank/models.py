import uuid
from django.db import models


class CurriculumWeek(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    term = models.ForeignKey(
        'schools.Term', on_delete=models.CASCADE, related_name='curriculum_weeks',
    )
    class_subject = models.ForeignKey(
        'academics.ClassSubject', on_delete=models.CASCADE, related_name='curriculum_weeks',
    )
    week_number = models.PositiveIntegerField()
    topic = models.CharField(max_length=255, blank=True, default='')
    is_covered = models.BooleanField(default=False)
    covered_at = models.DateTimeField(null=True, blank=True)
    covered_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='topics_covered',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['week_number']
        constraints = [
            models.UniqueConstraint(
                fields=['term', 'class_subject', 'week_number'],
                name='unique_curriculum_week',
            ),
        ]

    def __str__(self):
        return f'{self.class_subject} W{self.week_number}: {self.topic}'


class Question(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    curriculum_week = models.ForeignKey(
        CurriculumWeek, on_delete=models.CASCADE, related_name='questions',
    )
    question_text = models.TextField()
    options = models.JSONField(default=list)
    correct_index = models.PositiveSmallIntegerField()
    image_url = models.URLField(null=True, blank=True)
    created_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='questions_created',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return self.question_text[:60]
