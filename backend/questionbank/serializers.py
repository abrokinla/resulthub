from rest_framework import serializers

from .models import CurriculumWeek, Question


class CurriculumWeekSerializer(serializers.ModelSerializer):
    class_subject_name = serializers.SerializerMethodField()
    subject_name = serializers.CharField(source='class_subject.subject.name', read_only=True)
    class_name = serializers.CharField(source='class_subject.class_group.name', read_only=True)
    question_count = serializers.SerializerMethodField()
    covered_by_name = serializers.CharField(source='covered_by.name', read_only=True)

    class Meta:
        model = CurriculumWeek
        fields = [
            'id', 'term', 'class_subject', 'class_subject_name', 'subject_name',
            'class_name', 'week_number', 'topic', 'is_covered', 'covered_at',
            'covered_by', 'covered_by_name', 'question_count', 'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id', 'class_subject_name', 'subject_name', 'class_name',
            'covered_at', 'covered_by', 'covered_by_name', 'question_count',
            'created_at', 'updated_at',
        ]

    def get_class_subject_name(self, obj):
        return f'{obj.class_subject.class_group.name} — {obj.class_subject.subject.name}'

    def get_question_count(self, obj):
        return obj.questions.count()

    def validate_topic(self, value):
        return (value or '').strip()

    def validate_week_number(self, value):
        if value < 1:
            raise serializers.ValidationError('Week number must be at least 1.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        school_id = request.user.school_id if request else None
        class_subject = attrs.get('class_subject') or getattr(self.instance, 'class_subject', None)
        term = attrs.get('term') or getattr(self.instance, 'term', None)
        week_number = attrs.get('week_number') or getattr(self.instance, 'week_number', None)
        if school_id:
            if class_subject and class_subject.class_group.school_id != school_id:
                raise serializers.ValidationError({'class_subject': 'Class subject must belong to your school.'})
            if term and term.school_id != school_id:
                raise serializers.ValidationError({'term': 'Term must belong to your school.'})
        if class_subject and term and week_number:
            qs = CurriculumWeek.objects.filter(
                class_subject=class_subject, term=term, week_number=week_number
            )
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'week_number': 'This week already exists for this subject and term.'}
                )
            meta = term.meta
            if meta['total_weeks'] and week_number > meta['total_weeks']:
                raise serializers.ValidationError(
                    {'week_number': f"Week number cannot exceed the term's {meta['total_weeks']} weeks."}
                )
        return attrs


class QuestionSerializer(serializers.ModelSerializer):
    class_name = serializers.CharField(source='curriculum_week.class_subject.class_group.name', read_only=True)
    subject_name = serializers.CharField(source='curriculum_week.class_subject.subject.name', read_only=True)
    week_number = serializers.IntegerField(source='curriculum_week.week_number', read_only=True)
    week_topic = serializers.CharField(source='curriculum_week.topic', read_only=True)

    class Meta:
        model = Question
        fields = [
            'id', 'curriculum_week', 'class_name', 'subject_name', 'week_number',
            'week_topic', 'question_text', 'options', 'correct_index',
            'image_url', 'created_by', 'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'class_name', 'subject_name', 'week_number', 'week_topic',
            'created_by', 'created_at', 'updated_at',
        ]

    def validate_question_text(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Question text is required.')
        return value.strip()

    def validate_options(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError('Options must be a list.')
        cleaned = []
        for option in value:
            if option is None:
                cleaned.append('')
            else:
                cleaned.append(str(option).strip())
        if len(cleaned) < 4:
            raise serializers.ValidationError('Provide at least 4 options.')
        if any(not opt for opt in cleaned):
            raise serializers.ValidationError('Options cannot be empty.')
        if len(cleaned) > 8:
            raise serializers.ValidationError('Maximum 8 options allowed.')
        return cleaned

    def validate(self, attrs):
        options = attrs.get('options') or getattr(self.instance, 'options', [])
        correct_index = attrs.get('correct_index', getattr(self.instance, 'correct_index', None))
        if correct_index is not None:
            if correct_index < 0 or correct_index >= len(options):
                raise serializers.ValidationError(
                    {'correct_index': 'Correct answer must be one of the options.'}
                )
        week = attrs.get('curriculum_week') or getattr(self.instance, 'curriculum_week', None)
        request = self.context.get('request')
        school_id = request.user.school_id if request else None
        if school_id and week and week.class_subject.class_group.school_id != school_id:
            raise serializers.ValidationError({'curriculum_week': 'Week must belong to your school.'})
        return attrs
