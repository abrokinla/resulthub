from decimal import Decimal

from django.db.models import Q, Sum

from academics.models import ClassGroup, Student
from .models import Discount, FeeItem, Payment, StudentFeeCharge

ZERO = Decimal('0.00')


def money(value):
    return f'{value:.2f}'


def load_term_finance_context(school_id, term_id):
    fee_items = list(
        FeeItem.objects.filter(school_id=school_id, term_id=term_id)
    )
    discounts = list(
        Discount.objects.filter(school_id=school_id, term_id=term_id)
    )
    charges = list(
        StudentFeeCharge.objects.filter(
            school_id=school_id, term_id=term_id,
        ).select_related('fee_item', 'payment')
    )
    paid_by_student = {
        row['student_id']: row['total']
        for row in Payment.objects.filter(
            school_id=school_id, term_id=term_id,
        ).values('student_id').annotate(total=Sum('amount'))
    }
    discounts_by_student = {}
    for discount in discounts:
        discounts_by_student.setdefault(discount.student_id, []).append(discount)
    charges_by_student = {}
    for charge in charges:
        charges_by_student.setdefault(charge.student_id, []).append(charge)
    return {
        'fee_items': fee_items,
        'discounts': discounts,
        'charges': charges,
        'paid_by_student': paid_by_student,
        'discounts_by_student': discounts_by_student,
        'charges_by_student': charges_by_student,
    }


def _fee_applies_to_student(fee, student):
    if fee.scope == 'ALL':
        return True
    if fee.scope == 'CLASS':
        return fee.class_group_id == student.class_group_id
    if fee.scope == 'STUDENT':
        return fee.student_id == student.id
    return False


def _student_breakdown(student, context, extra_optional_fees=(), extra_discounts=()):
    compulsory_items = [
        fee for fee in context['fee_items']
        if not fee.is_optional and _fee_applies_to_student(fee, student)
    ]
    compulsory_total = sum((fee.amount for fee in compulsory_items), ZERO)

    existing_charges = context['charges_by_student'].get(student.id, [])
    extra_fees = list(extra_optional_fees)
    optional_total = sum(
        (charge.amount for charge in existing_charges), ZERO
    ) + sum((fee.amount for fee in extra_fees), ZERO)

    existing_discounts = context['discounts_by_student'].get(student.id, [])
    extra_discount_rows = list(extra_discounts)
    discount_total = sum(
        (discount.amount for discount in existing_discounts), ZERO
    ) + sum((row['amount'] for row in extra_discount_rows), ZERO)

    gross = compulsory_total + optional_total
    expected = gross - discount_total
    if expected < ZERO:
        expected = ZERO
    paid = context['paid_by_student'].get(student.id, ZERO)
    balance = expected - paid
    if expected <= ZERO and paid <= ZERO:
        status_label = 'NO_FEE'
    elif balance <= ZERO:
        status_label = 'PAID'
    elif paid > ZERO:
        status_label = 'PARTIAL'
    else:
        status_label = 'OWING'

    return {
        'student': student,
        'compulsory_items': compulsory_items,
        'existing_charges': existing_charges,
        'extra_optional_fees': extra_fees,
        'existing_discounts': existing_discounts,
        'extra_discounts': extra_discount_rows,
        'compulsory': compulsory_total,
        'optional': optional_total,
        'discount': discount_total,
        'gross': gross,
        'expected': expected,
        'paid': paid,
        'balance': balance,
        'status': status_label,
    }


def student_projection(school_id, term_id, student, extra_optional_fees=(), extra_discounts=()):
    context = load_term_finance_context(school_id, term_id)
    return _student_breakdown(
        student, context,
        extra_optional_fees=extra_optional_fees,
        extra_discounts=extra_discounts,
    )


def build_account_rows(
    school_id,
    term_id,
    *,
    student_id=None,
    class_group=None,
    search='',
):
    context = load_term_finance_context(school_id, term_id)
    involved_ids = (
        set(context['paid_by_student'].keys())
        | set(context['discounts_by_student'].keys())
        | set(context['charges_by_student'].keys())
        | {
            fee.student_id for fee in context['fee_items']
            if fee.scope == 'STUDENT' and fee.student_id
        }
    )
    students = (
        Student.objects.filter(school_id=school_id)
        .filter(Q(status='ACTIVE') | Q(id__in=involved_ids))
        .select_related('class_group')
        .distinct()
    )
    if student_id:
        students = students.filter(id=student_id)
    if class_group:
        students = students.filter(class_group_id=class_group)
    if search:
        students = students.filter(
            Q(first_name__icontains=search)
            | Q(last_name__icontains=search)
            | Q(reg_number__icontains=search)
            | Q(parent_phone__icontains=search)
        )

    rows = [
        _student_breakdown(student, context)
        for student in students
    ]
    return rows, context


def serialize_ledger_row(breakdown):
    student = breakdown['student']
    fees = [
        {
            'fee_item_id': str(fee.id),
            'name': fee.name,
            'amount': money(fee.amount),
            'kind': fee.kind,
            'scope': fee.scope,
            'is_optional': False,
        }
        for fee in breakdown['compulsory_items']
    ]
    optional_charges = [
        {
            'id': str(charge.id),
            'fee_item_id': str(charge.fee_item_id),
            'name': charge.fee_item.name,
            'amount': money(charge.amount),
            'payment_id': str(charge.payment_id) if charge.payment_id else None,
        }
        for charge in breakdown['existing_charges']
    ]
    discounts = [
        {
            'id': str(discount.id),
            'name': discount.name,
            'amount': money(discount.amount),
            'payment_id': str(discount.payment_id) if discount.payment_id else None,
        }
        for discount in breakdown['existing_discounts']
    ]
    return {
        'student_id': str(student.id),
        'student_name': student.full_name,
        'reg_number': student.reg_number,
        'class_group': str(student.class_group_id),
        'class_name': student.class_group.name,
        'parent_phone': student.parent_phone,
        'compulsory': money(breakdown['compulsory']),
        'optional_total': money(breakdown['optional']),
        'discount_total': money(breakdown['discount']),
        'gross': money(breakdown['gross']),
        'expected': money(breakdown['expected']),
        'paid': money(breakdown['paid']),
        'balance': money(breakdown['balance']),
        'status': breakdown['status'],
        'fees': fees,
        'optional_charges': optional_charges,
        'discounts': discounts,
    }


def class_fee_summary(school_id, term_id, context=None):
    if context is None:
        context = load_term_finance_context(school_id, term_id)
    all_student_fee = sum(
        (
            fee.amount for fee in context['fee_items']
            if not fee.is_optional and fee.scope == 'ALL'
        ),
        ZERO,
    )
    class_totals = {}
    for fee in context['fee_items']:
        if not fee.is_optional and fee.scope == 'CLASS' and fee.class_group_id:
            class_totals[fee.class_group_id] = (
                class_totals.get(fee.class_group_id, ZERO) + fee.amount
            )
    summary = []
    for cg in ClassGroup.objects.filter(school_id=school_id).order_by('order', 'name'):
        class_total = class_totals.get(cg.id, ZERO)
        summary.append({
            'class_group': str(cg.id),
            'class_name': cg.name,
            'term_fee': money(class_total),
            'all_student_fee': money(all_student_fee),
            'per_student_total': money(all_student_fee + class_total),
        })
    return summary, all_student_fee
