from rest_framework import serializers

from .models import Discount, Expense, FeeItem, Payment


class FeeItemSerializer(serializers.ModelSerializer):
    class_name = serializers.CharField(source='class_group.name', read_only=True)
    student_name = serializers.SerializerMethodField()
    term_name = serializers.CharField(source='term.name', read_only=True)
    term_year = serializers.CharField(source='term.academic_year', read_only=True)

    class Meta:
        model = FeeItem
        fields = [
            'id', 'term', 'term_name', 'term_year', 'class_group', 'class_name',
            'student', 'student_name', 'name', 'kind', 'amount', 'created_at',
        ]
        read_only_fields = ['id', 'class_name', 'student_name', 'term_name', 'term_year', 'created_at']

    def get_student_name(self, obj):
        return obj.student.full_name if obj.student else None

    def validate(self, attrs):
        request = self.context.get('request')
        school_id = request.user.school_id if request else None
        term = attrs.get('term') or getattr(self.instance, 'term', None)
        class_group = attrs.get('class_group') or getattr(self.instance, 'class_group', None)
        student = attrs.get('student') or getattr(self.instance, 'student', None)
        if school_id:
            if term and term.school_id != school_id:
                raise serializers.ValidationError({'term': 'Term must belong to your school.'})
            if class_group and class_group.school_id != school_id:
                raise serializers.ValidationError({'class_group': 'Class must belong to your school.'})
            if student and student.school_id != school_id:
                raise serializers.ValidationError({'student': 'Student must belong to your school.'})
        if student and class_group and student.class_group_id != class_group.id:
            raise serializers.ValidationError({'student': 'Student is not in the selected class.'})
        if not class_group and not student:
            raise serializers.ValidationError('Select a class or a student for this fee.')
        if attrs.get('amount', getattr(self.instance, 'amount', None)) is not None:
            amount = attrs.get('amount', getattr(self.instance, 'amount', 0))
            if amount <= 0:
                raise serializers.ValidationError({'amount': 'Amount must be greater than zero.'})
        return attrs


class DiscountSerializer(serializers.ModelSerializer):
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    term_name = serializers.CharField(source='term.name', read_only=True)

    class Meta:
        model = Discount
        fields = [
            'id', 'term', 'term_name', 'student', 'student_name', 'name',
            'amount', 'created_at',
        ]
        read_only_fields = ['id', 'term_name', 'student_name', 'created_at']

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('Amount must be greater than zero.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        school_id = request.user.school_id if request else None
        term = attrs.get('term') or getattr(self.instance, 'term', None)
        student = attrs.get('student') or getattr(self.instance, 'student', None)
        if school_id:
            if term and term.school_id != school_id:
                raise serializers.ValidationError({'term': 'Term must belong to your school.'})
            if student and student.school_id != school_id:
                raise serializers.ValidationError({'student': 'Student must belong to your school.'})
        return attrs


class PaymentSerializer(serializers.ModelSerializer):
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    class_name = serializers.CharField(source='student.class_group.name', read_only=True)
    term_name = serializers.CharField(source='term.name', read_only=True)

    class Meta:
        model = Payment
        fields = [
            'id', 'term', 'term_name', 'student', 'student_name', 'class_name',
            'amount', 'method', 'reference', 'notes', 'paid_on', 'recorded_by',
            'created_at',
        ]
        read_only_fields = ['id', 'term_name', 'student_name', 'class_name', 'recorded_by', 'created_at']

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('Amount must be greater than zero.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        school_id = request.user.school_id if request else None
        term = attrs.get('term') or getattr(self.instance, 'term', None)
        student = attrs.get('student') or getattr(self.instance, 'student', None)
        if school_id:
            if term and term.school_id != school_id:
                raise serializers.ValidationError({'term': 'Term must belong to your school.'})
            if student and student.school_id != school_id:
                raise serializers.ValidationError({'student': 'Student must belong to your school.'})
        return attrs


class ExpenseSerializer(serializers.ModelSerializer):
    term_name = serializers.CharField(source='term.name', read_only=True)

    class Meta:
        model = Expense
        fields = [
            'id', 'term', 'term_name', 'category', 'description', 'amount',
            'spent_on', 'recorded_by', 'created_at',
        ]
        read_only_fields = ['id', 'term_name', 'recorded_by', 'created_at']

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('Amount must be greater than zero.')
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        school_id = request.user.school_id if request else None
        term = attrs.get('term') or getattr(self.instance, 'term', None)
        if school_id and term and term.school_id != school_id:
            raise serializers.ValidationError({'term': 'Term must belong to your school.'})
        return attrs
