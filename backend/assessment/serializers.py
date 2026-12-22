from rest_framework import serializers

from .models import Score


class ScoreSerializer(serializers.ModelSerializer):
    class Meta:
        model = Score
        fields = [
            'id', 'student', 'class_subject', 'term', 'ca1', 'ca2', 'exam',
            'updated_by', 'updated_at',
        ]
        read_only_fields = ['id', 'updated_by', 'updated_at']
