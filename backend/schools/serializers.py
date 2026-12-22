from rest_framework import serializers

from .models import School, SchoolConfig, Term


class SchoolSerializer(serializers.ModelSerializer):
    class Meta:
        model = School
        fields = [
            'id', 'name', 'slug', 'code', 'email', 'phone', 'address',
            'logo_url', 'created_at',
        ]
        read_only_fields = ['id', 'slug', 'code', 'logo_url', 'created_at']


class SchoolConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = SchoolConfig
        fields = [
            'id', 'ca1_max', 'ca2_max', 'exam_max', 'pass_threshold',
            'distinction_threshold', 'rating_scale',
        ]
        read_only_fields = ['id']

    def validate(self, attrs):
        for field in ('ca1_max', 'ca2_max', 'exam_max'):
            value = attrs.get(field, getattr(self.instance, field, None))
            if value is not None and value <= 0:
                raise serializers.ValidationError({field: 'Must be greater than 0.'})
        scale = attrs.get('rating_scale', getattr(self.instance, 'rating_scale', None))
        if scale is not None:
            if not isinstance(scale, list) or not scale:
                raise serializers.ValidationError({'rating_scale': 'Provide a non-empty list of grades.'})
            for i, entry in enumerate(scale):
                if not isinstance(entry, dict):
                    raise serializers.ValidationError({'rating_scale': f'Entry {i + 1} is invalid.'})
                for key in ('grade', 'min', 'max'):
                    if key not in entry:
                        raise serializers.ValidationError({'rating_scale': f'Entry {i + 1} missing {key}.'})
        return attrs


class TermSerializer(serializers.ModelSerializer):
    total_weeks = serializers.SerializerMethodField()
    mid_term_date = serializers.SerializerMethodField()
    mid_term_week = serializers.SerializerMethodField()
    weeks = serializers.SerializerMethodField()

    class Meta:
        model = Term
        fields = [
            'id', 'name', 'academic_year', 'start_date', 'end_date',
            'is_current', 'total_weeks', 'mid_term_date', 'mid_term_week',
            'weeks', 'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'total_weeks', 'mid_term_date', 'mid_term_week', 'weeks',
            'created_at', 'updated_at',
        ]

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end and start >= end:
            raise serializers.ValidationError({'end_date': 'End date must be after start date.'})
        return attrs

    def get_total_weeks(self, obj):
        return obj.meta['total_weeks']

    def get_mid_term_date(self, obj):
        return obj.meta['mid_term_date']

    def get_mid_term_week(self, obj):
        return obj.meta['mid_term_week']

    def get_weeks(self, obj):
        return obj.meta['weeks']
