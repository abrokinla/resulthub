from rest_framework import serializers

from .models import AttendanceRecord


class AttendanceRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = AttendanceRecord
        fields = ['id', 'student', 'date', 'status', 'marked_by', 'updated_at']
        read_only_fields = ['id', 'marked_by', 'updated_at']
