from django.db import transaction
from rest_framework import serializers

from .models import Discount, Expense, FeeItem, Payment, StudentFeeCharge
from .services import money, student_projection


class FeeItemSerializer(serializers.ModelSerializer):
    class_name = serializers.CharField(source='class_group.name', read_only=True)
    student_name = serializers.SerializerMethodField()
    term_name = serializers.CharField(source='term.name', read_only=True)
    term_year = serializers.CharField(source='term.academic_year', read_only=True)

    class Meta:
        model = FeeItem
        fields = [
            'id', 'term', 'term_name', 'term_year', 'class_group', 'class_name',
            'student', 'student_name', 'name', 'kind', 'scope', 'is_optional',
            'amount', 'created_at',
        ]
        read_only_fields = [
            'id', 'class_name', 'student_name', 'term_name', 'term_year', 'created_at',
        ]
        extra_kwargs = {
            'scope': {'required': False},
        }

    def get_student_name(self, obj):
        return obj.student.full_name if obj.student else None

    def validate(self, attrs):
        request = self.context.get('request')
        school_id = request.user.school_id if request else None
        instance = self.instance

        def current(field):
            if field in attrs:
                return attrs[field]
            return getattr(instance, field, None) if instance else None

        term = current('term')
        class_group = current('class_group')
        student = current('student')
        if school_id:
            if term and term.school_id != school_id:
                raise serializers.ValidationError({'term': 'Term must belong to your school.'})
            if class_group and class_group.school_id != school_id:
                raise serializers.ValidationError({'class_group': 'Class must belong to your school.'})
            if student and student.school_id != school_id:
                raise serializers.ValidationError({'student': 'Student must belong to your school.'})

        scope = attrs.get('scope')
        if not scope:
            if instance is None or 'class_group' in attrs or 'student' in attrs:
                if student:
                    scope = 'STUDENT'
                elif class_group:
                    scope = 'CLASS'
                elif instance is not None:
                    scope = instance.scope
                else:
                    scope = 'CLASS'
            else:
                scope = instance.scope

        is_optional = attrs.get(
            'is_optional',
            getattr(instance, 'is_optional', False) if instance else False,
        )

        if scope == 'ALL':
            if class_group or student:
                raise serializers.ValidationError({
                    'scope': 'All-student fees cannot target a class or student.',
                })
        elif scope == 'CLASS':
            if not class_group:
                raise serializers.ValidationError({'class_group': 'Select a class for this fee.'})
            if student:
                raise serializers.ValidationError({'student': 'Class fees cannot target one student.'})
        elif scope == 'STUDENT':
            if not student:
                raise serializers.ValidationError({'student': 'Select a student for this fee.'})
            if class_group:
                raise serializers.ValidationError({'class_group': 'Student fees cannot target a whole class.'})
        else:
            raise serializers.ValidationError({'scope': 'Select a valid fee scope.'})

        if is_optional and scope == 'STUDENT':
            raise serializers.ValidationError({
                'is_optional': 'Optional fees can only apply to all students or a class.',
            })

        amount = current('amount')
        if amount is not None and amount <= 0:
            raise serializers.ValidationError({'amount': 'Amount must be greater than zero.'})

        attrs['scope'] = scope
        attrs['is_optional'] = is_optional
        return attrs


class DiscountSerializer(serializers.ModelSerializer):
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    term_name = serializers.CharField(source='term.name', read_only=True)

    class Meta:
        model = Discount
        fields = [
            'id', 'term', 'term_name', 'student', 'student_name', 'name',
            'amount', 'payment', 'recorded_by', 'created_at',
        ]
        read_only_fields = [
            'id', 'term_name', 'student_name', 'payment', 'recorded_by', 'created_at',
        ]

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


class InlineDiscountSerializer(serializers.Serializer):
    name = serializers.CharField(
        max_length=150, required=False, allow_blank=True, default='Discount',
    )
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('Amount must be greater than zero.')
        return value


class PaymentSerializer(serializers.ModelSerializer):
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    class_name = serializers.CharField(source='student.class_group.name', read_only=True)
    term_name = serializers.CharField(source='term.name', read_only=True)
    optional_fee_ids = serializers.ListField(
        child=serializers.UUIDField(), write_only=True, required=False,
    )
    discounts = InlineDiscountSerializer(many=True, write_only=True, required=False)
    applied_optional_fees = serializers.SerializerMethodField()
    applied_discounts = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = [
            'id', 'term', 'term_name', 'student', 'student_name', 'class_name',
            'amount', 'method', 'reference', 'notes', 'paid_on', 'recorded_by',
            'created_at', 'optional_fee_ids', 'discounts',
            'applied_optional_fees', 'applied_discounts',
        ]
        read_only_fields = [
            'id', 'term_name', 'student_name', 'class_name', 'recorded_by',
            'created_at', 'applied_optional_fees', 'applied_discounts',
        ]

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

        if self.instance is not None:
            if attrs.get('optional_fee_ids') or attrs.get('discounts'):
                raise serializers.ValidationError(
                    'Optional fees and discounts can only be added when recording a payment.'
                )
            return attrs

        fee_ids = [str(fee_id) for fee_id in attrs.get('optional_fee_ids', [])]
        if len(fee_ids) != len(set(fee_ids)):
            raise serializers.ValidationError({
                'optional_fee_ids': 'Each optional fee can only be selected once.',
            })

        self._optional_fee_items = []
        if fee_ids:
            fees = list(
                FeeItem.objects.filter(
                    id__in=fee_ids, school_id=school_id, term_id=term.id,
                )
            )
            fees_by_id = {str(fee.id): fee for fee in fees}
            if len(fees_by_id) != len(fee_ids):
                raise serializers.ValidationError({
                    'optional_fee_ids': 'One or more optional fees were not found for this term.',
                })
            for fee_id in fee_ids:
                fee = fees_by_id[fee_id]
                if not fee.is_optional:
                    raise serializers.ValidationError({
                        'optional_fee_ids': f'{fee.name} is a compulsory fee, not an optional add-on.',
                    })
                if fee.scope == 'CLASS' and fee.class_group_id != student.class_group_id:
                    raise serializers.ValidationError({
                        'optional_fee_ids': f'{fee.name} does not apply to this student\'s class.',
                    })
                if fee.scope == 'STUDENT':
                    raise serializers.ValidationError({
                        'optional_fee_ids': f'{fee.name} cannot be selected as an optional add-on.',
                    })
            already_charged = list(
                StudentFeeCharge.objects.filter(
                    student=student, fee_item__in=fees,
                ).values_list('fee_item__name', flat=True)
            )
            if already_charged:
                raise serializers.ValidationError({
                    'optional_fee_ids': (
                        'Already added for this student: ' + ', '.join(already_charged)
                    ),
                })
            self._optional_fee_items = [fees_by_id[fee_id] for fee_id in fee_ids]

        inline_discounts = attrs.get('discounts') or []
        self._inline_discounts = inline_discounts
        if inline_discounts:
            projection = student_projection(
                school_id,
                term.id,
                student,
                extra_optional_fees=self._optional_fee_items,
                extra_discounts=inline_discounts,
            )
            if projection['discount'] > projection['gross']:
                raise serializers.ValidationError({
                    'discounts': 'Total discounts cannot exceed the student\'s fees.',
                })
        return attrs

    def create(self, validated_data):
        optional_fee_ids = validated_data.pop('optional_fee_ids', [])
        inline_discounts = validated_data.pop('discounts', [])
        optional_fees = getattr(self, '_optional_fee_items', [])
        if not optional_fees and optional_fee_ids:
            optional_fees = list(FeeItem.objects.filter(id__in=optional_fee_ids))
        recorded_by = validated_data.get('recorded_by')
        with transaction.atomic():
            payment = Payment.objects.create(**validated_data)
            for fee in optional_fees:
                StudentFeeCharge.objects.create(
                    school_id=payment.school_id,
                    term_id=payment.term_id,
                    student_id=payment.student_id,
                    fee_item=fee,
                    amount=fee.amount,
                    payment=payment,
                    created_by=recorded_by,
                )
            for row in inline_discounts:
                name = (row.get('name') or '').strip() or 'Discount'
                Discount.objects.create(
                    school_id=payment.school_id,
                    term_id=payment.term_id,
                    student_id=payment.student_id,
                    name=name,
                    amount=row['amount'],
                    payment=payment,
                    recorded_by=recorded_by,
                )
        return payment

    def get_applied_optional_fees(self, obj):
        return [
            {
                'id': str(charge.id),
                'fee_item': str(charge.fee_item_id),
                'name': charge.fee_item.name,
                'amount': money(charge.amount),
            }
            for charge in obj.optional_charges.all()
        ]

    def get_applied_discounts(self, obj):
        return [
            {
                'id': str(discount.id),
                'name': discount.name,
                'amount': money(discount.amount),
            }
            for discount in obj.payment_discounts.all()
        ]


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
