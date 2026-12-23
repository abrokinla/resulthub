from rest_framework import serializers

from core.utils import normalize_phone
from .models import ClassGroup, ClassSubject, Student, StudentSubject, Subject


def _request_school(serializer):
    request = serializer.context.get('request')
    return request.user.school if request and request.user and request.user.school else None


class ClassGroupSerializer(serializers.ModelSerializer):
    class_teacher_name = serializers.SerializerMethodField()
    student_count = serializers.SerializerMethodField()
    subject_count = serializers.SerializerMethodField()

    class Meta:
        model = ClassGroup
        fields = [
            'id', 'name', 'section', 'order', 'class_teacher',
            'class_teacher_name', 'student_count', 'subject_count',
            'created_at',
        ]
        read_only_fields = [
            'id', 'class_teacher_name', 'student_count', 'subject_count', 'created_at',
        ]

    def get_class_teacher_name(self, obj):
        return obj.class_teacher.name if obj.class_teacher else None

    def get_student_count(self, obj):
        if hasattr(obj, 'student_total'):
            return obj.student_total
        return getattr(obj, 'student_count', None) if hasattr(obj, 'student_count') else obj.students.count()

    def get_subject_count(self, obj):
        if hasattr(obj, 'subject_total'):
            return obj.subject_total
        return obj.class_subjects.count()

    def validate_name(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Class name is required.')
        return value.strip()

    def validate_class_teacher(self, teacher):
        if teacher is None:
            return None
        school = _request_school(self)
        if school and teacher.school_id != school.id:
            raise serializers.ValidationError('Teacher must belong to your school.')
        if teacher.role != 'TEACHER':
            raise serializers.ValidationError('Only teacher accounts can be assigned as class teacher.')
        qs = ClassGroup.objects.filter(class_teacher=teacher)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('This teacher is already a class teacher for another class.')
        return teacher

    def validate(self, attrs):
        school = _request_school(self)
        name = attrs.get('name', getattr(self.instance, 'name', None))
        if school and name:
            qs = ClassGroup.objects.filter(school=school, name__iexact=name.strip())
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({'name': 'A class with this name already exists.'})
        return attrs


class SubjectSerializer(serializers.ModelSerializer):
    class Meta:
        model = Subject
        fields = ['id', 'name', 'code', 'created_at']
        read_only_fields = ['id', 'created_at']

    def validate_name(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Subject name is required.')
        return value.strip()

    def validate(self, attrs):
        school = _request_school(self)
        name = attrs.get('name', getattr(self.instance, 'name', None))
        if school and name:
            qs = Subject.objects.filter(school=school, name__iexact=name.strip())
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({'name': 'A subject with this name already exists.'})
        return attrs


class ClassSubjectSerializer(serializers.ModelSerializer):
    class_name = serializers.CharField(source='class_group.name', read_only=True)
    section = serializers.CharField(source='class_group.section', read_only=True)
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    subject_code = serializers.CharField(source='subject.code', read_only=True)
    teacher_name = serializers.SerializerMethodField()
    student_count = serializers.SerializerMethodField()

    class Meta:
        model = ClassSubject
        fields = [
            'id', 'class_group', 'class_name', 'section', 'subject',
            'subject_name', 'subject_code', 'teacher', 'teacher_name',
            'student_count', 'created_at',
        ]
        read_only_fields = [
            'id', 'class_name', 'section', 'subject_name', 'subject_code',
            'teacher_name', 'student_count', 'created_at',
        ]

    def get_teacher_name(self, obj):
        return obj.teacher.name if obj.teacher else None

    def get_student_count(self, obj):
        if hasattr(obj, 'enrollment_total'):
            return obj.enrollment_total
        return obj.enrollments.count()

    def validate(self, attrs):
        school = _request_school(self)
        class_group = attrs.get('class_group', getattr(self.instance, 'class_group', None))
        subject = attrs.get('subject', getattr(self.instance, 'subject', None))
        teacher = attrs.get('teacher', getattr(self.instance, 'teacher', None))
        if school and class_group and class_group.school_id != school.id:
            raise serializers.ValidationError({'class_group': 'Class must belong to your school.'})
        if school and subject and subject.school_id != school.id:
            raise serializers.ValidationError({'subject': 'Subject must belong to your school.'})
        if teacher is not None:
            if school and teacher.school_id != school.id:
                raise serializers.ValidationError({'teacher': 'Teacher must belong to your school.'})
            if teacher.role != 'TEACHER':
                raise serializers.ValidationError({'teacher': 'Only teacher accounts can be assigned.'})
        if class_group and subject:
            qs = ClassSubject.objects.filter(class_group=class_group, subject=subject)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError('This subject is already offered in this class.')
        return attrs


class StudentSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(read_only=True)
    class_name = serializers.CharField(source='class_group.name', read_only=True)
    section = serializers.CharField(source='class_group.section', read_only=True)
    has_account = serializers.SerializerMethodField()
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, min_length=6)
    parent_phone = serializers.CharField(max_length=32)
    parent_name = serializers.CharField(required=False, allow_blank=True, default='')

    class Meta:
        model = Student
        fields = [
            'id', 'first_name', 'last_name', 'full_name', 'reg_number',
            'class_group', 'class_name', 'section', 'parent_phone',
            'parent_name', 'status', 'has_account', 'password', 'created_at',
        ]
        read_only_fields = [
            'id', 'full_name', 'reg_number', 'class_name', 'section',
            'has_account', 'created_at',
        ]

    def get_has_account(self, obj):
        return obj.user_id is not None

    def validate_parent_phone(self, value):
        try:
            return normalize_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))

    def validate_first_name(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('First name is required.')
        return value.strip()

    def validate_last_name(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Last name is required.')
        return value.strip()

    def validate(self, attrs):
        school = _request_school(self)
        class_group = attrs.get('class_group', getattr(self.instance, 'class_group', None))
        if school and class_group and class_group.school_id != school.id:
            raise serializers.ValidationError({'class_group': 'Class must belong to your school.'})
        return attrs


class StudentSubjectSerializer(serializers.ModelSerializer):
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    reg_number = serializers.CharField(source='student.reg_number', read_only=True)
    class_name = serializers.CharField(source='class_subject.class_group.name', read_only=True)
    subject_name = serializers.CharField(source='class_subject.subject.name', read_only=True)
    class_subject_id = serializers.UUIDField(source='class_subject.id', read_only=True)

    class Meta:
        model = StudentSubject
        fields = [
            'id', 'student', 'student_name', 'reg_number', 'class_subject',
            'class_subject_id', 'class_name', 'subject_name', 'created_at',
        ]
        read_only_fields = ['id', 'student_name', 'reg_number', 'class_name', 'subject_name', 'class_subject_id', 'created_at']

    def validate(self, attrs):
        request = self.context.get('request')
        user = request.user if request else None
        school = user.school if user and user.school else None
        student = attrs.get('student') or getattr(self.instance, 'student', None)
        class_subject = attrs.get('class_subject') or getattr(self.instance, 'class_subject', None)
        if school:
            if student and student.school_id != school.id:
                raise serializers.ValidationError({'student': 'Student must belong to your school.'})
            if class_subject and class_subject.class_group.school_id != school.id:
                raise serializers.ValidationError({'class_subject': 'Subject must belong to your school.'})
        if student and class_subject and student.class_group_id != class_subject.class_group_id:
            raise serializers.ValidationError('Student is not in the class offering this subject.')
        qs = StudentSubject.objects.all()
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if student and class_subject and qs.filter(student=student, class_subject=class_subject).exists():
            raise serializers.ValidationError('Student is already enrolled in this subject.')
        return attrs
