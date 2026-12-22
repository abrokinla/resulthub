import uuid
from django.db import models


class Score(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(
        'academics.Student', on_delete=models.CASCADE, related_name='scores',
    )
    class_subject = models.ForeignKey(
        'academics.ClassSubject', on_delete=models.CASCADE, related_name='scores',
    )
    term = models.ForeignKey(
        'schools.Term', on_delete=models.CASCADE, related_name='scores',
    )
    ca1 = models.FloatField(null=True, blank=True)
    ca2 = models.FloatField(null=True, blank=True)
    exam = models.FloatField(null=True, blank=True)
    updated_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='scores_updated',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['student__last_name', 'student__first_name']
        constraints = [
            models.UniqueConstraint(
                fields=['student', 'class_subject', 'term'],
                name='unique_score_student_subject_term',
            ),
        ]

    def __str__(self):
        return f'{self.student} — {self.class_subject} — {self.term}'
