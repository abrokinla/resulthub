from django.db.models import Sum
from rest_framework import viewsets
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from accounts.permissions import has_module
from schools.models import Term
from .models import Discount, Expense, FeeItem, Payment
from .serializers import (
    DiscountSerializer,
    ExpenseSerializer,
    FeeItemSerializer,
    PaymentSerializer,
)
from .services import (
    ZERO,
    build_account_rows,
    class_fee_summary,
    money,
    serialize_ledger_row,
)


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
        optional = self.request.query_params.get('is_optional')
        if optional is not None:
            if optional.lower() in ('1', 'true', 'yes'):
                qs = qs.filter(is_optional=True)
            elif optional.lower() in ('0', 'false', 'no'):
                qs = qs.filter(is_optional=False)
        return qs

    def perform_create(self, serializer):
        serializer.save(school_id=self.request.user.school_id)


class DiscountViewSet(viewsets.ModelViewSet):
    serializer_class = DiscountSerializer
    permission_classes = [IsFinanceUser]

    def get_queryset(self):
        qs = Discount.objects.filter(
            school_id=self.request.user.school_id
        ).select_related('term', 'student', 'payment', 'recorded_by')
        return _term_filter(qs, self.request)

    def perform_create(self, serializer):
        serializer.save(
            school_id=self.request.user.school_id,
            recorded_by=self.request.user,
        )


class PaymentViewSet(viewsets.ModelViewSet):
    serializer_class = PaymentSerializer
    permission_classes = [IsFinanceUser]

    def get_queryset(self):
        qs = Payment.objects.filter(
            school_id=self.request.user.school_id
        ).select_related(
            'term', 'student', 'student__class_group',
        ).prefetch_related(
            'optional_charges__fee_item', 'payment_discounts',
        )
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
                'compulsory_expected': '0.00',
                'optional_selected': '0.00',
                'discounts_applied': '0.00',
                'collected': '0.00',
                'outstanding': '0.00',
                'students': 0,
                'fully_paid': 0,
                'partial': 0,
                'owing': 0,
                'no_fee': 0,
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

    rows, _ = build_account_rows(school_id, term_id)

    expected_total = ZERO
    compulsory_total = ZERO
    optional_total = ZERO
    discounts_total = ZERO
    collected = ZERO
    outstanding = ZERO
    fully_paid = 0
    partial = 0
    owing = 0
    no_fee = 0
    active_students = 0
    for row in rows:
        student = row['student']
        if student.status == 'ACTIVE':
            active_students += 1
        compulsory_total += row['compulsory']
        optional_total += row['optional']
        discounts_total += row['discount']
        expected_total += row['expected']
        collected += row['paid']
        if row['status'] == 'NO_FEE':
            no_fee += 1
        elif row['status'] == 'PAID':
            fully_paid += 1
        else:
            owing += 1
            if row['status'] == 'PARTIAL':
                partial += 1
            if row['balance'] > ZERO:
                outstanding += row['balance']

    return Response({
        'term': {'id': str(term.id), 'name': term.name, 'academic_year': term.academic_year},
        'income': money(income),
        'expenses': money(expense_total),
        'net': money(income - expense_total),
        'expected': money(expected_total),
        'compulsory_expected': money(compulsory_total),
        'optional_selected': money(optional_total),
        'discounts_applied': money(discounts_total),
        'collected': money(collected),
        'outstanding': money(outstanding),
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
            return Response({
                'term': None,
                'all_student_fee': '0.00',
                'class_fees': [],
                'rows': [],
            })
        term_id = term.id
    else:
        term = Term.objects.filter(pk=term_id, school_id=school_id).first()
        if not term:
            return Response({'error': 'Term not found.'}, status=404)

    rows, context = build_account_rows(
        school_id,
        term_id,
        class_group=request.query_params.get('class_group'),
        search=(request.query_params.get('search') or '').strip(),
    )
    class_summary, all_student_fee = class_fee_summary(school_id, term_id, context)
    return Response({
        'term': {'id': str(term.id), 'name': term.name, 'academic_year': term.academic_year},
        'all_student_fee': money(all_student_fee),
        'class_fees': class_summary,
        'rows': [serialize_ledger_row(row) for row in rows],
    })
