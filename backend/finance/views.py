from decimal import Decimal

from django.db.models import Q, Sum
from rest_framework import viewsets
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from academics.models import ClassGroup, Student
from accounts.permissions import has_module
from schools.models import Term
from .models import Discount, Expense, FeeItem, Payment
from .serializers import (
    DiscountSerializer,
    ExpenseSerializer,
    FeeItemSerializer,
    PaymentSerializer,
)

ZERO = Decimal('0.00')


class IsFinanceUser(BasePermission):
    message = 'Finance access required.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated or not user.school_id:
            return False
        return user.role == 'ADMIN' or has_module(user, 'finance')


def _term_filter(qs, request):
    term_id = request.query_params.get('term')
    if term_id:
        qs = qs.filter(term_id=term_id)
    student_id = request.query_params.get('student')
    if student_id:
        qs = qs.filter(student_id=student_id)
    return qs


class FeeItemViewSet(viewsets.ModelViewSet):
    serializer_class = FeeItemSerializer
    permission_classes = [IsFinanceUser]

    def get_queryset(self):
        qs = FeeItem.objects.filter(
            school_id=self.request.user.school_id
        ).select_related('term', 'class_group', 'student')
        term_id = self.request.query_params.get('term')
        if term_id:
            qs = qs.filter(term_id=term_id)
        class_group = self.request.query_params.get('class_group')
        if class_group:
            qs = qs.filter(class_group_id=class_group)
        kind = self.request.query_params.get('kind')
        if kind:
            qs = qs.filter(kind=kind)
        return qs

    def perform_create(self, serializer):
        serializer.save(school_id=self.request.user.school_id)


class DiscountViewSet(viewsets.ModelViewSet):
    serializer_class = DiscountSerializer
    permission_classes = [IsFinanceUser]

    def get_queryset(self):
        qs = Discount.objects.filter(
            school_id=self.request.user.school_id
        ).select_related('term', 'student')
        return _term_filter(qs, self.request)

    def perform_create(self, serializer):
        serializer.save(school_id=self.request.user.school_id)


class PaymentViewSet(viewsets.ModelViewSet):
    serializer_class = PaymentSerializer
    permission_classes = [IsFinanceUser]

    def get_queryset(self):
        qs = Payment.objects.filter(
            school_id=self.request.user.school_id
        ).select_related('term', 'student', 'student__class_group')
        qs = _term_filter(qs, self.request)
        class_group = self.request.query_params.get('class_group')
        if class_group:
            qs = qs.filter(student__class_group_id=class_group)
        return qs

    def perform_create(self, serializer):
        serializer.save(
            school_id=self.request.user.school_id,
            recorded_by=self.request.user,
        )


class ExpenseViewSet(viewsets.ModelViewSet):
    serializer_class = ExpenseSerializer
    permission_classes = [IsFinanceUser]

    def get_queryset(self):
        qs = Expense.objects.filter(
            school_id=self.request.user.school_id
        ).select_related('term')
        term_id = self.request.query_params.get('term')
        if term_id:
            qs = qs.filter(term_id=term_id)
        return qs

    def perform_create(self, serializer):
        serializer.save(
            school_id=self.request.user.school_id,
            recorded_by=self.request.user,
        )


@api_view(['GET'])
@permission_classes([IsFinanceUser])
def finance_summary(request):
    school_id = request.user.school_id
    term_id = request.query_params.get('term')
    if not term_id:
        term = Term.objects.filter(school_id=school_id, is_current=True).first()
        if not term:
            return Response({
                'term': None,
                'income': '0.00',
                'expenses': '0.00',
                'net': '0.00',
                'expected': '0.00',
                'collected': '0.00',
                'outstanding': '0.00',
                'students': 0,
                'fully_paid': 0,
                'partial': 0,
                'owing': 0,
            })
        term_id = term.id
    else:
        term = Term.objects.filter(pk=term_id, school_id=school_id).first()
        if not term:
            return Response({'error': 'Term not found.'}, status=404)

    payments = Payment.objects.filter(school_id=school_id, term_id=term_id)
    expenses = Expense.objects.filter(school_id=school_id, term_id=term_id)
    income = payments.aggregate(v=Sum('amount'))['v'] or ZERO
    expense_total = expenses.aggregate(v=Sum('amount'))['v'] or ZERO

    fee_items = list(
        FeeItem.objects.filter(school_id=school_id, term_id=term_id)
    )
    discounts = list(
        Discount.objects.filter(school_id=school_id, term_id=term_id)
    )

    class_fees = {}
    student_fees = {}
    for item in fee_items:
        if item.class_group_id and not item.student_id:
            class_fees[item.class_group_id] = class_fees.get(item.class_group_id, ZERO) + item.amount
        elif item.student_id:
            student_fees[item.student_id] = student_fees.get(item.student_id, ZERO) + item.amount

    student_discounts = {}
    for discount in discounts:
        student_discounts[discount.student_id] = (
            student_discounts.get(discount.student_id, ZERO) + discount.amount
        )

    paid_by_student = {
        row['student_id']: row['total']
        for row in payments.values('student_id').annotate(total=Sum('amount'))
    }

    involved_ids = (
        set(paid_by_student.keys())
        | set(student_discounts.keys())
        | set(student_fees.keys())
    )
    students = list(
        Student.objects.filter(school_id=school_id)
        .filter(Q(status='ACTIVE') | Q(id__in=involved_ids))
        .select_related('class_group')
        .distinct()
    )

    expected_total = ZERO
    collected = ZERO
    outstanding = ZERO
    fully_paid = 0
    partial = 0
    owing = 0
    no_fee = 0
    active_students = 0
    for student in students:
        if student.status == 'ACTIVE':
            active_students += 1
        expected = (
            class_fees.get(student.class_group_id, ZERO)
            + student_fees.get(student.id, ZERO)
            - student_discounts.get(student.id, ZERO)
        )
        if expected < 0:
            expected = ZERO
        paid = paid_by_student.get(student.id, ZERO)
        expected_total += expected
        collected += paid
        balance = expected - paid
        if expected <= 0 and paid <= 0:
            no_fee += 1
        elif balance <= 0:
            fully_paid += 1
        elif paid > 0:
            partial += 1
            owing += 1
            outstanding += balance
        else:
            owing += 1
            outstanding += balance

    return Response({
        'term': {'id': str(term.id), 'name': term.name, 'academic_year': term.academic_year},
        'income': f'{income:.2f}',
        'expenses': f'{expense_total:.2f}',
        'net': f'{income - expense_total:.2f}',
        'expected': f'{expected_total:.2f}',
        'collected': f'{collected:.2f}',
        'outstanding': f'{outstanding:.2f}',
        'students': active_students,
        'fully_paid': fully_paid,
        'partial': partial,
        'owing': owing,
        'no_fee': no_fee,
    })


@api_view(['GET'])
@permission_classes([IsFinanceUser])
def finance_ledger(request):
    school_id = request.user.school_id
    term_id = request.query_params.get('term')
    if not term_id:
        term = Term.objects.filter(school_id=school_id, is_current=True).first()
        if not term:
            return Response({'term': None, 'class_fees': {}, 'rows': []})
        term_id = term.id
    else:
        term = Term.objects.filter(pk=term_id, school_id=school_id).first()
        if not term:
            return Response({'error': 'Term not found.'}, status=404)

    fee_items = list(FeeItem.objects.filter(school_id=school_id, term_id=term_id))
    discounts = list(Discount.objects.filter(school_id=school_id, term_id=term_id))
    payments = Payment.objects.filter(school_id=school_id, term_id=term_id)

    class_fees = {}
    student_fees = {}
    for item in fee_items:
        if item.class_group_id and not item.student_id:
            class_fees[item.class_group_id] = class_fees.get(item.class_group_id, ZERO) + item.amount
        elif item.student_id:
            student_fees[item.student_id] = student_fees.get(item.student_id, ZERO) + item.amount

    student_discounts = {}
    for discount in discounts:
        student_discounts[discount.student_id] = (
            student_discounts.get(discount.student_id, ZERO) + discount.amount
        )
    paid_by_student = {
        row['student_id']: row['total']
        for row in payments.values('student_id').annotate(total=Sum('amount'))
    }

    involved_ids = (
        set(paid_by_student.keys())
        | set(student_discounts.keys())
        | set(student_fees.keys())
    )
    students = (
        Student.objects.filter(school_id=school_id)
        .filter(Q(status='ACTIVE') | Q(id__in=involved_ids))
        .select_related('class_group')
        .distinct()
    )
    class_group = request.query_params.get('class_group')
    if class_group:
        students = students.filter(class_group_id=class_group)
    search = (request.query_params.get('search') or '').strip()
    if search:
        students = students.filter(
            Q(first_name__icontains=search)
            | Q(last_name__icontains=search)
            | Q(reg_number__icontains=search)
            | Q(parent_phone__icontains=search)
        )

    rows = []
    for student in students:
        expected = (
            class_fees.get(student.class_group_id, ZERO)
            + student_fees.get(student.id, ZERO)
            - student_discounts.get(student.id, ZERO)
        )
        if expected < 0:
            expected = ZERO
        paid = paid_by_student.get(student.id, ZERO)
        balance = expected - paid
        if expected <= 0 and paid <= 0:
            status_label = 'NO_FEE'
        elif balance <= 0:
            status_label = 'PAID'
        elif paid > 0:
            status_label = 'PARTIAL'
        else:
            status_label = 'OWING'
        rows.append({
            'student_id': str(student.id),
            'student_name': student.full_name,
            'reg_number': student.reg_number,
            'class_group': str(student.class_group_id),
            'class_name': student.class_group.name,
            'parent_phone': student.parent_phone,
            'expected': f'{expected:.2f}',
            'paid': f'{paid:.2f}',
            'balance': f'{balance:.2f}',
            'status': status_label,
        })

    class_summary = []
    for cg in ClassGroup.objects.filter(school_id=school_id).order_by('order', 'name'):
        class_summary.append({
            'class_group': str(cg.id),
            'class_name': cg.name,
            'term_fee': f"{class_fees.get(cg.id, ZERO):.2f}",
        })

    return Response({
        'term': {'id': str(term.id), 'name': term.name, 'academic_year': term.academic_year},
        'class_fees': class_summary,
        'rows': rows,
    })
