from rest_framework import serializers

from .models import DEFAULT_RATING_SCALE, School, SchoolConfig, Term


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
        instance = self.instance
        ca1 = attrs.get('ca1_max', getattr(instance, 'ca1_max', 20))
        ca2 = attrs.get('ca2_max', getattr(instance, 'ca2_max', 20))
        exam = attrs.get('exam_max', getattr(instance, 'exam_max', 60))
        for field, value in (('ca1_max', ca1), ('ca2_max', ca2), ('exam_max', exam)):
            if value is None or value <= 0:
                raise serializers.ValidationError({field: 'Must be greater than 0.'})
        total_max = ca1 + ca2 + exam
        pass_threshold = attrs.get('pass_threshold', getattr(instance, 'pass_threshold', 40))
        distinction = attrs.get('distinction_threshold', getattr(instance, 'distinction_threshold', 70))
        for field, value in (('pass_threshold', pass_threshold), ('distinction_threshold', distinction)):
            if value is None or value < 0 or value > total_max:
                raise serializers.ValidationError({field: f'Must be between 0 and {total_max:g}.'})
        if pass_threshold >= distinction:
            raise serializers.ValidationError(
                {'distinction_threshold': 'Distinction threshold must be greater than the pass threshold.'}
            )
        if 'rating_scale' in attrs:
            scale = attrs.get('rating_scale')
            if not isinstance(scale, list) or not scale:
                raise serializers.ValidationError({'rating_scale': 'Provide a non-empty list of grades.'})
            for i, entry in enumerate(scale):
                if not isinstance(entry, dict):
                    raise serializers.ValidationError({'rating_scale': f'Entry {i + 1} is invalid.'})
                for key in ('grade', 'min', 'max'):
                    if key not in entry:
                        raise serializers.ValidationError({'rating_scale': f'Entry {i + 1} missing {key}.'})
                if not str(entry.get('grade') or '').strip():
                    raise serializers.ValidationError({'rating_scale': f'Entry {i + 1} needs a grade name.'})
                try:
                    low = float(entry['min'])
                    high = float(entry['max'])
                except (TypeError, ValueError):
                    raise serializers.ValidationError({'rating_scale': f'Entry {i + 1} has invalid min/max values.'})
                if low > high:
                    raise serializers.ValidationError({'rating_scale': f'Entry {i + 1} has min greater than max.'})
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not data.get('rating_scale'):
            data['rating_scale'] = [dict(entry) for entry in DEFAULT_RATING_SCALE]
        return data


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

    def validate_academic_year(self, value):
        year = (value or '').strip()
        if not year:
            raise serializers.ValidationError('Academic year is required.')
        return year

    def validate(self, attrs):
        instance = self.instance
        start = attrs.get('start_date', getattr(instance, 'start_date', None))
        end = attrs.get('end_date', getattr(instance, 'end_date', None))
        if start and end and start >= end:
            raise serializers.ValidationError({'end_date': 'End date must be after start date.'})
        if instance and instance.is_current and attrs.get('is_current') is False:
            raise serializers.ValidationError(
                {'is_current': 'A current term cannot be unset. Set another term as current instead.'}
            )
        request = self.context.get('request')
        school = getattr(request.user, 'school', None) if request else None
        if school is None and instance is not None:
            school = instance.school
        name = attrs.get('name', getattr(instance, 'name', None))
        year = attrs.get('academic_year', getattr(instance, 'academic_year', None))
        if school and name and year:
            qs = Term.objects.filter(school=school, name=name, academic_year=year)
            if instance is not None:
                qs = qs.exclude(pk=instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'academic_year': 'This term already exists for that academic year.'}
                )
        return attrs

    def get_total_weeks(self, obj):
        return obj.meta['total_weeks']

    def get_mid_term_date(self, obj):
        return obj.meta['mid_term_date']

    def get_mid_term_week(self, obj):
        return obj.meta['mid_term_week']

    def get_weeks(self, obj):
        return obj.meta['weeks']
