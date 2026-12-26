import uuid
from django.db import models


class FeeItem(models.Model):
    KIND_CHOICES = [
        ('TUITION', 'Tuition'),
        ('ADDITIONAL', 'Additional'),
    ]
    SCOPE_CHOICES = [
        ('ALL', 'All students'),
        ('CLASS', 'Class'),
        ('STUDENT', 'Student'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='fee_items',
    )
    term = models.ForeignKey(
        'schools.Term', on_delete=models.CASCADE, related_name='fee_items',
    )
    class_group = models.ForeignKey(
        'academics.ClassGroup', on_delete=models.CASCADE, null=True, blank=True,
        related_name='fee_items',
    )
    student = models.ForeignKey(
        'academics.Student', on_delete=models.CASCADE, null=True, blank=True,
        related_name='specific_fee_items',
    )
    name = models.CharField(max_length=150)
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, default='ADDITIONAL')
    scope = models.CharField(max_length=16, choices=SCOPE_CHOICES, default='CLASS')
    is_optional = models.BooleanField(default=False)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['kind', 'name']

    def __str__(self):
        return f'{self.name} — {self.amount}'


class StudentFeeCharge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='student_fee_charges',
    )
    term = models.ForeignKey(
        'schools.Term', on_delete=models.CASCADE, related_name='student_fee_charges',
    )
    student = models.ForeignKey(
        'academics.Student', on_delete=models.CASCADE, related_name='fee_charges',
    )
    fee_item = models.ForeignKey(
        FeeItem, on_delete=models.CASCADE, related_name='student_charges',
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    payment = models.ForeignKey(
        'Payment', on_delete=models.CASCADE, null=True, blank=True,
        related_name='optional_charges',
    )
    created_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='optional_charges_created',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['student', 'fee_item'],
                name='unique_optional_fee_charge_per_student',
            ),
        ]

    def __str__(self):
        return f'{self.student} — {self.fee_item.name} ({self.amount})'


class Discount(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='discounts',
    )
    term = models.ForeignKey(
        'schools.Term', on_delete=models.CASCADE, related_name='discounts',
    )
    student = models.ForeignKey(
        'academics.Student', on_delete=models.CASCADE, related_name='discounts',
    )
    payment = models.ForeignKey(
        'Payment', on_delete=models.CASCADE, null=True, blank=True,
        related_name='payment_discounts',
    )
    name = models.CharField(max_length=150, blank=True, default='Discount')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    recorded_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='discounts_recorded',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.student} — {self.amount}'


class Payment(models.Model):
    METHOD_CHOICES = [
        ('CASH', 'Cash'),
        ('BANK_TRANSFER', 'Bank Transfer'),
        ('POS', 'POS'),
        ('OTHER', 'Other'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='payments',
    )
    term = models.ForeignKey(
        'schools.Term', on_delete=models.CASCADE, related_name='payments',
    )
    student = models.ForeignKey(
        'academics.Student', on_delete=models.CASCADE, related_name='payments',
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=20, choices=METHOD_CHOICES, default='CASH')
    reference = models.CharField(max_length=100, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    paid_on = models.DateField()
    recorded_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='payments_recorded',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-paid_on', '-created_at']

    def __str__(self):
        return f'{self.student} — {self.amount}'


class Expense(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    school = models.ForeignKey(
        'schools.School', on_delete=models.CASCADE, related_name='expenses',
    )
    term = models.ForeignKey(
        'schools.Term', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='expenses',
    )
    category = models.CharField(max_length=100, blank=True, default='General')
    description = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    spent_on = models.DateField()
    recorded_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='expenses_recorded',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-spent_on', '-created_at']

    def __str__(self):
        return f'{self.description} — {self.amount}'
