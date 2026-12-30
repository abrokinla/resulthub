'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Icon } from '@/components/icons';
import { SearchableStudentSelect } from '@/components/searchable-student-select';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  SectionTabs,
  Select,
  StatCard,
  Textarea,
} from '@/components/ui';
import { api, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { formatDate, formatMoney, termLabel, todayInput } from '@/lib/format';
import type {
  ClassGroup,
  Discount,
  Expense,
  FeeItem,
  FinanceSummary,
  LedgerRow,
  Payment,
  Student,
  Term,
} from '@/lib/types';

interface LedgerResponse {
  term: { id: string; name: string; academic_year: string } | null;
  all_student_fee: string;
  class_fees: {
    class_group: string;
    class_name: string;
    term_fee: string;
    all_student_fee: string;
    per_student_total: string;
  }[];
  rows: LedgerRow[];
}

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'ledger', label: 'Student Ledger' },
  { id: 'fees', label: 'Fees & Charges' },
  { id: 'payments', label: 'Payments' },
  { id: 'discounts', label: 'Discounts' },
  { id: 'expenses', label: 'Expenses' },
];

const emptySummary: FinanceSummary = {
  term: null,
  income: '0.00',
  expenses: '0.00',
  net: '0.00',
  expected: '0.00',
  compulsory_expected: '0.00',
  optional_selected: '0.00',
  discounts_applied: '0.00',
  collected: '0.00',
  outstanding: '0.00',
  students: 0,
  fully_paid: 0,
  partial: 0,
  owing: 0,
  no_fee: 0,
};

const emptyLedger: LedgerResponse = { term: null, all_student_fee: '0.00', class_fees: [], rows: [] };

function positiveAmount(value: string): number | null {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export default function FinancePage() {
  const { user } = useAuth();
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [termId, setTermId] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [summary, setSummary] = useState<FinanceSummary>(emptySummary);
  const [ledger, setLedger] = useState<LedgerResponse>(emptyLedger);
  const [fees, setFees] = useState<FeeItem[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingTerm, setLoadingTerm] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');

  const [feeModal, setFeeModal] = useState(false);
  const [feeForm, setFeeForm] = useState({ kind: 'TUITION', target: 'class', class_group: '', student: '', name: 'Tuition Fee', amount: '', is_optional: false });
  const [feeError, setFeeError] = useState('');
  const [paymentModal, setPaymentModal] = useState(false);
  const [paymentClassFilter, setPaymentClassFilter] = useState('');
  const [paymentForm, setPaymentForm] = useState({
    student: '',
    amount: '',
    method: 'CASH',
    paid_on: todayInput(),
    reference: '',
    notes: '',
    optional_fee_ids: [] as string[],
    discounts: [] as { name: string; amount: string }[],
  });
  const [paymentError, setPaymentError] = useState('');
  const [discountModal, setDiscountModal] = useState(false);
  const [discountForm, setDiscountForm] = useState({ student: '', name: 'Discount', amount: '' });
  const [discountError, setDiscountError] = useState('');
  const [expenseModal, setExpenseModal] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ description: '', category: 'General', amount: '', spent_on: todayInput() });
  const [expenseError, setExpenseError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const canAccess = user?.role === 'ADMIN' || hasModule(user, 'finance');

  const loadTermData = useCallback(async (selectedTerm: string) => {
    if (!selectedTerm) return;
    const seq = ++requestSeq.current;
    setLoadingTerm(true);
    setError('');
    try {
      const results = await Promise.allSettled([
        api.get<FinanceSummary>(`/finance/summary/${qs({ term: selectedTerm })}`),
        api.get<LedgerResponse>(`/finance/ledger/${qs({ term: selectedTerm })}`),
        api.get<FeeItem[]>(`/finance/fees/${qs({ term: selectedTerm })}`),
        api.get<Payment[]>(`/finance/payments/${qs({ term: selectedTerm })}`),
        api.get<Discount[]>(`/finance/discounts/${qs({ term: selectedTerm })}`),
        api.get<Expense[]>(`/finance/expenses/${qs({ term: selectedTerm })}`),
      ]);
      if (seq !== requestSeq.current) return;
      const [summaryRes, ledgerRes, feesRes, paymentsRes, discountsRes, expensesRes] = results;
      if (summaryRes.status === 'fulfilled') setSummary(summaryRes.value);
      if (ledgerRes.status === 'fulfilled') setLedger(ledgerRes.value);
      if (feesRes.status === 'fulfilled') setFees(feesRes.value);
      if (paymentsRes.status === 'fulfilled') setPayments(paymentsRes.value);
      if (discountsRes.status === 'fulfilled') setDiscounts(discountsRes.value);
      if (expensesRes.status === 'fulfilled') setExpenses(expensesRes.value);
      const failed = results.find((item): item is PromiseRejectedResult => item.status === 'rejected');
      if (failed) {
        setError(
          failed.reason instanceof Error
            ? failed.reason.message
            : 'Some finance data could not be loaded.',
        );
      }
    } finally {
      if (seq === requestSeq.current) setLoadingTerm(false);
    }
  }, []);

  useEffect(() => {
    if (!user || !canAccess) return;
    let active = true;
    async function init() {
      setLoading(true);
      try {
        const [termList, classList, studentList] = await Promise.all([
          api.get<Term[]>('/terms/'),
          api.get<ClassGroup[]>('/classes/'),
          api.get<Student[]>('/students/'),
        ]);
        if (!active) return;
        setTerms(termList);
        setClasses(classList);
        setStudents(studentList);
        const current = termList.find((term) => term.is_current)?.id || termList[0]?.id || '';
        setTermId(current);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load finance page.');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [user, canAccess]);

  useEffect(() => {
    if (!termId) return;
    setSummary(emptySummary);
    setLedger(emptyLedger);
    setFees([]);
    setPayments([]);
    setDiscounts([]);
    setExpenses([]);
    setError('');
    loadTermData(termId);
  }, [termId, loadTermData]);

  useEffect(() => {
    return () => {
      requestSeq.current += 1;
    };
  }, []);

  const filteredLedgerRows = useMemo(() => {
    const query = ledgerSearch.trim().toLowerCase();
    if (!query) return ledger.rows;
    return ledger.rows.filter(
      (row) =>
        row.student_name.toLowerCase().includes(query) ||
        row.reg_number.toLowerCase().includes(query) ||
        row.class_name.toLowerCase().includes(query) ||
        row.parent_phone.toLowerCase().includes(query),
    );
  }, [ledger.rows, ledgerSearch]);

  const paymentStudents = useMemo(
    () => paymentClassFilter
      ? students.filter((student) => student.class_group === paymentClassFilter)
      : students,
    [students, paymentClassFilter],
  );
  const paymentStudent = useMemo(
    () => students.find((student) => student.id === paymentForm.student) || null,
    [students, paymentForm.student],
  );
  const paymentLedgerRow = useMemo(
    () => ledger.rows.find((row) => row.student_id === paymentForm.student) || null,
    [ledger.rows, paymentForm.student],
  );
  const paymentOptionalFees = useMemo(() => {
    if (!paymentStudent) return [];
    return fees.filter(
      (fee) =>
        fee.is_optional &&
        (fee.scope === 'ALL' || (fee.scope === 'CLASS' && fee.class_group === paymentStudent.class_group)),
    );
  }, [fees, paymentStudent]);
  const paymentExistingOptionalIds = useMemo(
    () => new Set((paymentLedgerRow?.optional_charges || []).map((charge) => charge.fee_item_id)),
    [paymentLedgerRow],
  );
  const paymentSelectedOptionalFees = useMemo(
    () => paymentOptionalFees.filter((fee) => paymentForm.optional_fee_ids.includes(fee.id)),
    [paymentOptionalFees, paymentForm.optional_fee_ids],
  );
  const paymentNewOptionalTotal = useMemo(
    () => paymentSelectedOptionalFees.reduce((sum, fee) => sum + Number(fee.amount), 0),
    [paymentSelectedOptionalFees],
  );
  const paymentNewDiscountTotal = useMemo(
    () =>
      paymentForm.discounts.reduce((sum, row) => {
        const amount = Number(row.amount);
        return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
      }, 0),
    [paymentForm.discounts],
  );
  const paymentProjectedGross = Number(paymentLedgerRow?.gross || 0) + paymentNewOptionalTotal;
  const paymentProjectedDiscount = Number(paymentLedgerRow?.discount_total || 0) + paymentNewDiscountTotal;
  const paymentProjectedExpected = Math.max(0, paymentProjectedGross - paymentProjectedDiscount);
  const paymentProjectedBalance = paymentProjectedExpected - Number(paymentLedgerRow?.paid || 0);
  const paymentAlreadyChargedTotal = paymentOptionalFees
    .filter((fee) => paymentExistingOptionalIds.has(fee.id))
    .reduce((sum, fee) => sum + Number(fee.amount), 0);

  function resetMessages() {
    setError('');
    setNotice('');
  }

  async function reload() {
    if (termId) await loadTermData(termId);
  }

  function openFeeModal() {
    resetMessages();
    setFeeForm({
      kind: 'TUITION',
      target: 'class',
      class_group: classes[0]?.id || '',
      student: students[0]?.id || '',
      name: 'Tuition Fee',
      amount: '',
      is_optional: false,
    });
    setFeeError('');
    setFeeModal(true);
  }

  async function saveFee(event: React.FormEvent) {
    event.preventDefault();
    resetMessages();
    setFeeError('');
    if (!feeForm.name.trim()) {
      setFeeError('Give this fee or charge a name.');
      return;
    }
    const amount = positiveAmount(feeForm.amount);
    if (amount === null) {
      setFeeError('Enter an amount greater than zero.');
      return;
    }
    if (feeForm.target === 'class' && !feeForm.class_group) {
      setFeeError('Select a class.');
      return;
    }
    if (feeForm.target === 'student' && !feeForm.student) {
      setFeeError('Select a student.');
      return;
    }
    const scope = feeForm.target === 'all' ? 'ALL' : feeForm.target === 'student' ? 'STUDENT' : 'CLASS';
    setSaving(true);
    try {
      await api.post('/finance/fees/', {
        term: termId,
        kind: feeForm.kind,
        name: feeForm.name.trim(),
        amount,
        scope,
        is_optional: feeForm.is_optional,
        class_group: feeForm.target === 'class' ? feeForm.class_group : null,
        student: feeForm.target === 'student' && !feeForm.is_optional ? feeForm.student : null,
      });
      setFeeModal(false);
      setNotice('Fee item saved.');
      await reload();
    } catch (err) {
      setFeeError(err instanceof Error ? err.message : 'Unable to save fee.');
    } finally {
      setSaving(false);
    }
  }

  function openPaymentModal(studentId?: string) {
    resetMessages();
    setPaymentClassFilter('');
    setPaymentForm({
      student: studentId || students[0]?.id || '',
      amount: '',
      method: 'CASH',
      paid_on: todayInput(),
      reference: '',
      notes: '',
      optional_fee_ids: [],
      discounts: [],
    });
    setPaymentError('');
    setPaymentModal(true);
  }

  function handlePaymentClassChange(classGroup: string) {
    setPaymentError('');
    setPaymentClassFilter(classGroup);
    setPaymentForm((prev) => {
      const current = students.find((student) => student.id === prev.student);
      if (current && (!classGroup || current.class_group === classGroup)) return prev;
      return {
        ...prev,
        student: '',
        optional_fee_ids: [],
        discounts: [],
      };
    });
  }

  function handlePaymentStudentChange(studentId: string) {
    setPaymentError('');
    setPaymentForm((prev) => {
      if (prev.student === studentId) return prev;
      return {
        ...prev,
        student: studentId,
        optional_fee_ids: [],
        discounts: [],
      };
    });
  }

  async function savePayment(event: React.FormEvent) {
    event.preventDefault();
    resetMessages();
    setPaymentError('');
    if (!paymentForm.student) {
      setPaymentError('Select a student.');
      return;
    }
    const amount = positiveAmount(paymentForm.amount);
    if (amount === null) {
      setPaymentError('Enter a payment amount greater than zero.');
      return;
    }
    if (!paymentForm.paid_on) {
      setPaymentError('Select the payment date.');
      return;
    }
    if (paymentForm.paid_on > todayInput()) {
      setPaymentError('Payment date cannot be in the future.');
      return;
    }
    const inlineDiscounts: { name: string; amount: number }[] = [];
    for (const row of paymentForm.discounts) {
      if (!row.name.trim() && !row.amount.trim()) continue;
      const discountAmount = positiveAmount(row.amount);
      if (discountAmount === null) {
        setPaymentError('Enter a discount amount greater than zero.');
        return;
      }
      inlineDiscounts.push({ name: row.name.trim() || 'Discount', amount: discountAmount });
    }
    if (paymentProjectedDiscount > paymentProjectedGross) {
      setPaymentError('Total discounts cannot exceed the student\'s fees.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/finance/payments/', {
        term: termId,
        student: paymentForm.student,
        amount,
        method: paymentForm.method,
        paid_on: paymentForm.paid_on,
        reference: paymentForm.reference.trim(),
        notes: paymentForm.notes.trim(),
        optional_fee_ids: paymentForm.optional_fee_ids,
        discounts: inlineDiscounts,
      });
      setPaymentModal(false);
      setNotice('Payment recorded.');
      await reload();
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSaving(false);
    }
  }

  function openDiscountModal() {
    resetMessages();
    setDiscountForm({ student: students[0]?.id || '', name: 'Discount', amount: '' });
    setDiscountError('');
    setDiscountModal(true);
  }

  async function saveDiscount(event: React.FormEvent) {
    event.preventDefault();
    resetMessages();
    setDiscountError('');
    if (!discountForm.student) {
      setDiscountError('Select a student.');
      return;
    }
    const amount = positiveAmount(discountForm.amount);
    if (amount === null) {
      setDiscountError('Enter a discount amount greater than zero.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/finance/discounts/', {
        term: termId,
        student: discountForm.student,
        name: discountForm.name.trim() || 'Discount',
        amount,
      });
      setDiscountModal(false);
      setNotice('Discount applied.');
      await reload();
    } catch (err) {
      setDiscountError(err instanceof Error ? err.message : 'Unable to apply discount.');
    } finally {
      setSaving(false);
    }
  }

  function openExpenseModal() {
    resetMessages();
    setExpenseForm({ description: '', category: 'General', amount: '', spent_on: todayInput() });
    setExpenseError('');
    setExpenseModal(true);
  }

  async function saveExpense(event: React.FormEvent) {
    event.preventDefault();
    resetMessages();
    setExpenseError('');
    if (!expenseForm.description.trim()) {
      setExpenseError('Enter a description for the expense.');
      return;
    }
    const amount = positiveAmount(expenseForm.amount);
    if (amount === null) {
      setExpenseError('Enter an amount greater than zero.');
      return;
    }
    if (!expenseForm.spent_on) {
      setExpenseError('Select the expense date.');
      return;
    }
    if (expenseForm.spent_on > todayInput()) {
      setExpenseError('Expense date cannot be in the future.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/finance/expenses/', {
        term: termId,
        description: expenseForm.description.trim(),
        category: expenseForm.category.trim() || 'General',
        amount,
        spent_on: expenseForm.spent_on,
      });
      setExpenseModal(false);
      setNotice('Expense recorded.');
      await reload();
    } catch (err) {
      setExpenseError(err instanceof Error ? err.message : 'Unable to record expense.');
    } finally {
      setSaving(false);
    }
  }

  async function removeItem(path: string, label: string) {
    if (saving || deletingId) return;
    if (!window.confirm(`Delete this ${label}?`)) return;
    resetMessages();
    setDeletingId(path);
    try {
      await api.delete(path);
      setNotice(`${label[0].toUpperCase()}${label.slice(1)} deleted.`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Unable to delete ${label}.`);
    } finally {
      setDeletingId(null);
    }
  }

  if (!canAccess) {
    return (
      <div>
        <PageHeader title="Finance" />
        <Alert tone="warning">Finance access is limited to school admins and authorised finance staff.</Alert>
      </div>
    );
  }

  if (loading) return <LoadingBlock label="Loading finance…" />;

  const selectedTerm = terms.find((term) => term.id === termId) || null;

  return (
    <div>
      <PageHeader
        title="Finance"
        subtitle="Track fee income, expenses, class fees, extra charges, student payments and outstanding balances."
        actions={
          <>
            <Button variant="secondary" onClick={openExpenseModal} disabled={!termId}><Icon name="plus" className="h-4 w-4" />Record expense</Button>
            <Button onClick={() => openPaymentModal()} disabled={!termId || students.length === 0}><Icon name="plus" className="h-4 w-4" />Record payment</Button>
          </>
        }
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      {terms.length === 0 ? (
        <Card><EmptyState title="No terms available" description="Create a term before recording fees and payments." /></Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-end gap-4 p-5">
              <Field label="Academic term" htmlFor="finance-term" className="w-full sm:w-72">
                <Select id="finance-term" value={termId} onChange={(event) => setTermId(event.target.value)}>
                  {terms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {termLabel(term.name)} · {term.academic_year}{term.is_current ? ' (Current)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              {selectedTerm && (
                <p className="pb-2 text-xs text-slate-500">
                  {formatDate(selectedTerm.start_date)} – {formatDate(selectedTerm.end_date)} · {students.length} students
                </p>
              )}
              {loadingTerm && <span className="pb-2 text-xs text-slate-500">Refreshing…</span>}
            </div>
          </Card>

          <SectionTabs tabs={TABS} active={activeTab} onChange={setActiveTab} />

          {activeTab === 'overview' && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label="Fees collected" value={formatMoney(summary.collected)} hint={`Net expected ${formatMoney(summary.expected)}`} tone="green" icon={<Icon name="finance" className="h-5 w-5" />} />
                <StatCard label="Outstanding" value={formatMoney(summary.outstanding)} hint={`${summary.owing} student${summary.owing === 1 ? '' : 's'} owing`} tone={Number(summary.outstanding) > 0 ? 'rose' : 'green'} icon={<Icon name="clock" className="h-5 w-5" />} />
                <StatCard label="Expenses" value={formatMoney(summary.expenses)} tone="amber" icon={<Icon name="finance" className="h-5 w-5" />} />
                <StatCard label="Net position" value={formatMoney(summary.net)} hint={`Income ${formatMoney(summary.income)}`} tone={Number(summary.net) >= 0 ? 'brand' : 'rose'} icon={<Icon name="scores" className="h-5 w-5" />} />
              </div>

              <Card>
                <CardHeader
                  title="Expected income this term"
                  subtitle={`Compulsory fees for ${summary.students} active student${summary.students === 1 ? '' : 's'}, plus optional fees selected at payment, less discounts.`}
                />
                <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Compulsory fees</p>
                    <p className="mt-1 text-xl font-semibold text-slate-900">{formatMoney(summary.compulsory_expected)}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Optional selected</p>
                    <p className="mt-1 text-xl font-semibold text-emerald-700">{formatMoney(summary.optional_selected)}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Discounts</p>
                    <p className="mt-1 text-xl font-semibold text-rose-700">−{formatMoney(summary.discounts_applied)}</p>
                  </div>
                  <div className="rounded-lg border border-brand-200 bg-brand-50 p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-brand-700">Net expected</p>
                    <p className="mt-1 text-xl font-semibold text-brand-900">{formatMoney(summary.expected)}</p>
                  </div>
                </div>
              </Card>

              <div className="grid gap-5 lg:grid-cols-3">
                <Card>
                  <CardHeader title="Payment status" subtitle={`${summary.students} active student${summary.students === 1 ? '' : 's'}`} />
                  <div className="space-y-3 p-5">
                    <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2.5 text-sm">
                      <span className="font-medium text-emerald-800">Fully paid</span>
                      <span className="text-lg font-semibold text-emerald-900">{summary.fully_paid}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2.5 text-sm">
                      <span className="font-medium text-amber-800">Part payment</span>
                      <span className="text-lg font-semibold text-amber-900">{summary.partial}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-rose-50 px-3 py-2.5 text-sm">
                      <span className="font-medium text-rose-800">Owing (incl. partial)</span>
                      <span className="text-lg font-semibold text-rose-900">{summary.owing}</span>
                    </div>
                  </div>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader
                    title="Compulsory fees by class"
                    subtitle="All-student fees plus class fees that every student in the class pays each term."
                    action={<Button variant="soft" size="sm" onClick={openFeeModal}><Icon name="plus" className="h-3.5 w-3.5" />Add fee</Button>}
                  />
                  {ledger.class_fees.length === 0 ? (
                    <EmptyState title="No classes found" description="Create classes before adding class fees." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-100 text-sm">
                        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="px-5 py-3 font-medium">Class</th>
                            <th className="px-5 py-3 text-right font-medium">All-student fees</th>
                            <th className="px-5 py-3 text-right font-medium">Class fee</th>
                            <th className="px-5 py-3 text-right font-medium">Per-student total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {ledger.class_fees.map((item) => (
                            <tr key={item.class_group}>
                              <td className="px-5 py-3 font-medium text-slate-800">{item.class_name}</td>
                              <td className="px-5 py-3 text-right text-slate-700">{formatMoney(item.all_student_fee)}</td>
                              <td className="px-5 py-3 text-right text-slate-700">{formatMoney(item.term_fee)}</td>
                              <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatMoney(item.per_student_total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>
            </>
          )}

          {activeTab === 'ledger' && (
            <Card>
              <CardHeader
                title="Student fee ledger"
                subtitle="Expected fees less discounts, compared with recorded payments."
                action={
                  <div className="relative w-64">
                    <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input value={ledgerSearch} onChange={(event) => setLedgerSearch(event.target.value)} placeholder="Search student, class or phone…" className="pl-9" />
                  </div>
                }
              />
              {filteredLedgerRows.length === 0 ? (
                <EmptyState
                  title={ledger.rows.length === 0 ? 'No students found' : 'No ledger entries match your search'}
                  description={ledger.rows.length === 0 ? 'Register students and add fees to build the fee ledger.' : 'Try a different search term.'}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Student</th>
                        <th className="px-5 py-3 font-medium">Class</th>
                        <th className="px-5 py-3 font-medium">Parent phone</th>
                        <th className="px-5 py-3 text-right font-medium">Expected</th>
                        <th className="px-5 py-3 text-right font-medium">Paid</th>
                        <th className="px-5 py-3 text-right font-medium">Balance</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLedgerRows.map((row) => (
                        <tr key={row.student_id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3">
                            <p className="font-medium text-slate-900">{row.student_name}</p>
                            <p className="text-xs text-slate-500">{row.reg_number}</p>
                          </td>
                          <td className="px-5 py-3 text-slate-700">{row.class_name}</td>
                          <td className="px-5 py-3 text-slate-700">{row.parent_phone}</td>
                          <td className="px-5 py-3 text-right text-slate-700">
                            <p>{formatMoney(row.expected)}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Fees {formatMoney(row.compulsory)}
                              {Number(row.optional_total) > 0 ? ` · Optional +${formatMoney(row.optional_total)}` : ''}
                              {Number(row.discount_total) > 0 ? ` · Discount −${formatMoney(row.discount_total)}` : ''}
                            </p>
                          </td>
                          <td className="px-5 py-3 text-right font-medium text-emerald-700">{formatMoney(row.paid)}</td>
                          <td className={`px-5 py-3 text-right font-semibold ${Number(row.balance) > 0 ? 'text-rose-700' : 'text-slate-700'}`}>{formatMoney(row.balance)}</td>
                          <td className="px-5 py-3">
                            <Badge tone={row.status === 'PAID' ? 'green' : row.status === 'PARTIAL' ? 'amber' : row.status === 'NO_FEE' ? 'slate' : 'rose'}>
                              {row.status === 'PAID' ? 'Paid' : row.status === 'PARTIAL' ? 'Partial' : row.status === 'NO_FEE' ? 'No fee' : 'Owing'}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Button variant="secondary" size="sm" onClick={() => openPaymentModal(row.student_id)}>Record payment</Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {activeTab === 'fees' && (
            <Card>
              <CardHeader
                title="Fees & extra charges"
                subtitle="Compulsory fees build expected income; optional add-ons are selected per student at payment time."
                action={<Button size="sm" onClick={openFeeModal}><Icon name="plus" className="h-4 w-4" />Add fee or charge</Button>}
              />
              {fees.length === 0 ? (
                <EmptyState
                  title="No fees or charges yet"
                  description="Add compulsory fees for all students or a class, and optional add-ons such as uniforms."
                  action={<Button onClick={openFeeModal}>Add first fee</Button>}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Name</th>
                        <th className="px-5 py-3 font-medium">Type</th>
                        <th className="px-5 py-3 font-medium">Applies to</th>
                        <th className="px-5 py-3 font-medium">Behaviour</th>
                        <th className="px-5 py-3 text-right font-medium">Amount</th>
                        <th className="px-5 py-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fees.map((fee) => (
                        <tr key={fee.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-medium text-slate-900">{fee.name}</td>
                          <td className="px-5 py-3"><Badge tone={fee.kind === 'TUITION' ? 'brand' : 'slate'}>{fee.kind === 'TUITION' ? 'Tuition' : 'Additional'}</Badge></td>
                          <td className="px-5 py-3 text-slate-700">
                            {fee.scope === 'ALL'
                              ? 'All students'
                              : fee.scope === 'STUDENT'
                                ? `${fee.student_name} (${fee.class_name || 'student'})`
                                : `All in ${fee.class_name || 'class'}`}
                          </td>
                          <td className="px-5 py-3">
                            <Badge tone={fee.is_optional ? 'amber' : 'green'}>{fee.is_optional ? 'Optional add-on' : 'Compulsory'}</Badge>
                          </td>
                          <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatMoney(fee.amount)}</td>
                          <td className="px-5 py-3 text-right">
                            <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" disabled={!!deletingId || saving} onClick={() => removeItem(`/finance/fees/${fee.id}/`, 'fee')}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {activeTab === 'payments' && (
            <Card>
              <CardHeader
                title="Payments"
                subtitle={`${payments.length} payment${payments.length === 1 ? '' : 's'} recorded this term`}
                action={<Button size="sm" onClick={() => openPaymentModal()} disabled={students.length === 0}><Icon name="plus" className="h-4 w-4" />Record payment</Button>}
              />
              {payments.length === 0 ? (
                <EmptyState
                  title="No payments recorded yet"
                  description="Record fee payments as parents pay to keep the ledger up to date."
                  action={<Button onClick={() => openPaymentModal()} disabled={students.length === 0}>Record payment</Button>}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Date</th>
                        <th className="px-5 py-3 font-medium">Student</th>
                        <th className="px-5 py-3 font-medium">Method</th>
                        <th className="px-5 py-3 font-medium">Reference</th>
                        <th className="px-5 py-3 text-right font-medium">Amount</th>
                        <th className="px-5 py-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payments.map((payment) => (
                        <tr key={payment.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 text-slate-700">{formatDate(payment.paid_on)}</td>
                          <td className="px-5 py-3">
                            <p className="font-medium text-slate-900">{payment.student_name}</p>
                            <p className="text-xs text-slate-500">{payment.class_name}</p>
                          </td>
                          <td className="px-5 py-3"><Badge tone="slate">{payment.method.replace('_', ' ')}</Badge></td>
                          <td className="px-5 py-3 text-slate-600">
                            <p>{payment.reference || '—'}</p>
                            {!!payment.applied_optional_fees?.length && (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Optional: {payment.applied_optional_fees.map((fee) => `${fee.name} +${formatMoney(fee.amount)}`).join(', ')}
                              </p>
                            )}
                            {!!payment.applied_discounts?.length && (
                              <p className="mt-0.5 text-[11px] text-rose-600">
                                Discounts: {payment.applied_discounts.map((discount) => `${discount.name} −${formatMoney(discount.amount)}`).join(', ')}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right font-semibold text-emerald-700">{formatMoney(payment.amount)}</td>
                          <td className="px-5 py-3 text-right">
                            <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" disabled={!!deletingId || saving} onClick={() => removeItem(`/finance/payments/${payment.id}/`, 'payment')}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {activeTab === 'discounts' && (
            <Card>
              <CardHeader
                title="Discounts"
                subtitle="Scholarships and fee discounts — including those added while recording a payment."
                action={<Button size="sm" onClick={openDiscountModal} disabled={students.length === 0}><Icon name="plus" className="h-4 w-4" />Add discount</Button>}
              />
              {discounts.length === 0 ? (
                <EmptyState
                  title="No discounts yet"
                  description="Apply discounts such as sibling or staff discounts to reduce expected fees."
                  action={<Button onClick={openDiscountModal} disabled={students.length === 0}>Add discount</Button>}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Student</th>
                        <th className="px-5 py-3 font-medium">Discount</th>
                        <th className="px-5 py-3 text-right font-medium">Amount</th>
                        <th className="px-5 py-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {discounts.map((discount) => (
                        <tr key={discount.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-medium text-slate-900">{discount.student_name}</td>
                          <td className="px-5 py-3 text-slate-700">{discount.name}</td>
                          <td className="px-5 py-3 text-right font-semibold text-rose-700">−{formatMoney(discount.amount)}</td>
                          <td className="px-5 py-3 text-right">
                            <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" disabled={!!deletingId || saving} onClick={() => removeItem(`/finance/discounts/${discount.id}/`, 'discount')}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {activeTab === 'expenses' && (
            <Card>
              <CardHeader
                title="Expenses"
                subtitle={`${expenses.length} expense${expenses.length === 1 ? '' : 's'} recorded this term`}
                action={<Button size="sm" onClick={openExpenseModal}><Icon name="plus" className="h-4 w-4" />Record expense</Button>}
              />
              {expenses.length === 0 ? (
                <EmptyState
                  title="No expenses recorded yet"
                  description="Record school spending to see net position on the finance overview."
                  action={<Button onClick={openExpenseModal}>Record expense</Button>}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Date</th>
                        <th className="px-5 py-3 font-medium">Description</th>
                        <th className="px-5 py-3 font-medium">Category</th>
                        <th className="px-5 py-3 text-right font-medium">Amount</th>
                        <th className="px-5 py-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {expenses.map((expense) => (
                        <tr key={expense.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 text-slate-700">{formatDate(expense.spent_on)}</td>
                          <td className="px-5 py-3 font-medium text-slate-900">{expense.description}</td>
                          <td className="px-5 py-3"><Badge tone="slate">{expense.category || 'General'}</Badge></td>
                          <td className="px-5 py-3 text-right font-semibold text-amber-700">{formatMoney(expense.amount)}</td>
                          <td className="px-5 py-3 text-right">
                            <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" disabled={!!deletingId || saving} onClick={() => removeItem(`/finance/expenses/${expense.id}/`, 'expense')}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      <Modal open={feeModal} title="Add fee or extra charge" onClose={() => setFeeModal(false)}>
        <form onSubmit={saveFee} className="space-y-4">
          {feeError && <Alert tone="danger">{feeError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fee type" htmlFor="fee-kind" required>
              <Select
                id="fee-kind"
                value={feeForm.kind}
                onChange={(event) => setFeeForm((prev) => ({ ...prev, kind: event.target.value, name: event.target.value === 'TUITION' ? 'Tuition Fee' : prev.name }))}
              >
                <option value="TUITION">Tuition fee</option>
                <option value="ADDITIONAL">Additional charge</option>
              </Select>
            </Field>
            <Field label="Name" htmlFor="fee-name" required>
              <Input id="fee-name" value={feeForm.name} onChange={(event) => setFeeForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="e.g. Tuition Fee, Uniform" />
            </Field>
            <Field label="Fee behaviour" htmlFor="fee-behaviour" required>
              <Select
                id="fee-behaviour"
                value={feeForm.is_optional ? 'optional' : 'compulsory'}
                onChange={(event) => {
                  const isOptional = event.target.value === 'optional';
                  setFeeForm((prev) => ({
                    ...prev,
                    is_optional: isOptional,
                    target: isOptional && prev.target === 'student' ? 'all' : prev.target,
                  }));
                }}
              >
                <option value="compulsory">Compulsory every term</option>
                <option value="optional">Optional add-on (select at payment)</option>
              </Select>
            </Field>
            <Field label="Applies to" htmlFor="fee-target" required>
              <Select id="fee-target" value={feeForm.target} onChange={(event) => setFeeForm((prev) => ({ ...prev, target: event.target.value }))}>
                <option value="all">All students</option>
                <option value="class">Entire class</option>
                {!feeForm.is_optional && <option value="student">One student</option>}
              </Select>
            </Field>
            {feeForm.target === 'class' && (
              <Field label="Class" htmlFor="fee-class" required>
                <Select id="fee-class" value={feeForm.class_group} onChange={(event) => setFeeForm((prev) => ({ ...prev, class_group: event.target.value }))}>
                  {classes.length === 0 && <option value="">No classes</option>}
                  {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
            )}
            {feeForm.target === 'student' && !feeForm.is_optional && (
              <Field label="Student" htmlFor="fee-student" required>
                <Select id="fee-student" value={feeForm.student} onChange={(event) => setFeeForm((prev) => ({ ...prev, student: event.target.value }))}>
                  {students.length === 0 && <option value="">No students</option>}
                  {students.map((student) => <option key={student.id} value={student.id}>{student.full_name} — {student.class_name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Amount (₦)" htmlFor="fee-amount" required className="sm:col-span-2">
              <Input id="fee-amount" type="number" min="0" step="0.01" value={feeForm.amount} onChange={(event) => setFeeForm((prev) => ({ ...prev, amount: event.target.value }))} placeholder="e.g. 50000" />
            </Field>
          </div>
          <p className="text-xs text-slate-500">
            {feeForm.is_optional
              ? 'Optional add-ons do not affect expected income until selected for a student while recording a payment. They remain available to both new and continuing students in the selected scope.'
              : 'Compulsory fees apply every term to every active student in the selected scope and count towards expected income.'}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFeeModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save fee</Button>
          </div>
        </form>
      </Modal>

      <Modal open={paymentModal} title="Record payment" onClose={() => setPaymentModal(false)} size="lg">
        <form onSubmit={savePayment} className="space-y-4">
          {paymentError && <Alert tone="danger">{paymentError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Class" htmlFor="payment-class">
              <Select
                id="payment-class"
                value={paymentClassFilter}
                onChange={(event) => handlePaymentClassChange(event.target.value)}
              >
                <option value="">All classes</option>
                {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </Field>
            <Field label="Student" htmlFor="payment-student" required>
              <SearchableStudentSelect
                id="payment-student"
                students={paymentStudents}
                value={paymentForm.student}
                onChange={handlePaymentStudentChange}
                placeholder={paymentStudents.length === 0 ? 'No students in this class' : 'Select a student'}
                disabled={paymentStudents.length === 0}
              />
            </Field>
          </div>

          {paymentStudent && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4" data-testid="payment-account-preview">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Student account preview</p>
              <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-500">Compulsory fees</p>
                  <p className="font-medium text-slate-900">{formatMoney(paymentLedgerRow?.compulsory || 0)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Optional charges</p>
                  <p className="font-medium text-slate-900">{formatMoney(Number(paymentLedgerRow?.optional_total || 0) + paymentNewOptionalTotal)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Discounts</p>
                  <p className="font-medium text-rose-700">−{formatMoney(paymentProjectedDiscount)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Expected after changes</p>
                  <p className="font-semibold text-slate-900">{formatMoney(paymentProjectedExpected)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Paid to date</p>
                  <p className="font-medium text-slate-900">{formatMoney(paymentLedgerRow?.paid || 0)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Balance after changes</p>
                  <p className={`font-semibold ${paymentProjectedBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{formatMoney(paymentProjectedBalance)}</p>
                </div>
              </div>
              {paymentAlreadyChargedTotal > 0 && (
                <p className="mt-3 text-[11px] text-slate-500">
                  Includes {formatMoney(paymentAlreadyChargedTotal)} in optional fees already added this term.
                </p>
              )}
            </div>
          )}

          {paymentStudent && (
            <div className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Optional add-ons</p>
                  <p className="text-xs text-slate-500">Checked fees are added to this student&apos;s bill for the term.</p>
                </div>
              </div>
              {paymentOptionalFees.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">No optional fees are set up for this student.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {paymentOptionalFees.map((fee) => {
                    const alreadyAdded = paymentExistingOptionalIds.has(fee.id);
                    const checked = alreadyAdded || paymentForm.optional_fee_ids.includes(fee.id);
                    return (
                      <label
                        key={fee.id}
                        className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm ${alreadyAdded ? 'border-slate-200 bg-slate-50 text-slate-500' : 'cursor-pointer border-slate-200 hover:border-brand-300 hover:bg-brand-50/40'}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={alreadyAdded}
                          onChange={() => setPaymentForm((prev) => ({
                            ...prev,
                            optional_fee_ids: prev.optional_fee_ids.includes(fee.id)
                              ? prev.optional_fee_ids.filter((id) => id !== fee.id)
                              : [...prev.optional_fee_ids, fee.id],
                          }))}
                          className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                        />
                        <span className="font-medium">{fee.name}</span>
                        {alreadyAdded && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-600">Already added</span>}
                        <span className="ml-auto font-semibold text-slate-800">{formatMoney(fee.amount)}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {paymentStudent && (
            <div className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Discounts</p>
                  <p className="text-xs text-slate-500">Add a scholarship or fee reduction to this payment.</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPaymentForm((prev) => ({
                    ...prev,
                    discounts: [...prev.discounts, { name: '', amount: '' }],
                  }))}
                >
                  <Icon name="plus" className="h-3.5 w-3.5" />Add discount
                </Button>
              </div>
              {!!paymentLedgerRow?.discounts.length && (
                <div className="mt-3 space-y-1 rounded-md bg-rose-50/70 px-3 py-2 text-xs text-rose-700">
                  {paymentLedgerRow.discounts.map((discount) => (
                    <div key={discount.id} className="flex justify-between gap-2">
                      <span>{discount.name} (already applied)</span>
                      <span className="font-medium">−{formatMoney(discount.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
              {paymentForm.discounts.length > 0 && (
                <div className="mt-3 space-y-2">
                  {paymentForm.discounts.map((row, index) => (
                    <div key={index} className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
                      <Input
                        aria-label={`Discount label ${index + 1}`}
                        value={row.name}
                        onChange={(event) => setPaymentForm((prev) => ({
                          ...prev,
                          discounts: prev.discounts.map((item, idx) => (
                            idx === index ? { ...item, name: event.target.value } : item
                          )),
                        }))}
                        placeholder="e.g. Scholarship"
                      />
                      <Input
                        aria-label={`Discount amount ${index + 1}`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.amount}
                        onChange={(event) => setPaymentForm((prev) => ({
                          ...prev,
                          discounts: prev.discounts.map((item, idx) => (
                            idx === index ? { ...item, amount: event.target.value } : item
                          )),
                        }))}
                        placeholder="Amount (₦)"
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove discount ${index + 1}`}
                        className="text-rose-600 hover:bg-rose-50"
                        onClick={() => setPaymentForm((prev) => ({
                          ...prev,
                          discounts: prev.discounts.filter((_, idx) => idx !== index),
                        }))}
                      >
                        <Icon name="trash" className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount (₦)" htmlFor="payment-amount" required>
              <Input id="payment-amount" type="number" min="0" step="0.01" value={paymentForm.amount} onChange={(event) => setPaymentForm((prev) => ({ ...prev, amount: event.target.value }))} placeholder="e.g. 25000" />
              <button
                type="button"
                className="mt-1 text-xs font-medium text-brand-700 hover:text-brand-800"
                onClick={() => setPaymentForm((prev) => ({ ...prev, amount: Math.max(0, paymentProjectedBalance).toFixed(2) }))}
              >
                Use full balance ({formatMoney(Math.max(0, paymentProjectedBalance))})
              </button>
            </Field>
            <Field label="Payment date" htmlFor="payment-date" required>
              <Input id="payment-date" type="date" value={paymentForm.paid_on} max={todayInput()} onChange={(event) => setPaymentForm((prev) => ({ ...prev, paid_on: event.target.value }))} />
            </Field>
            <Field label="Method" htmlFor="payment-method" required>
              <Select id="payment-method" value={paymentForm.method} onChange={(event) => setPaymentForm((prev) => ({ ...prev, method: event.target.value }))}>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank transfer</option>
                <option value="POS">POS</option>
                <option value="OTHER">Other</option>
              </Select>
            </Field>
            <Field label="Reference" htmlFor="payment-reference">
              <Input id="payment-reference" value={paymentForm.reference} onChange={(event) => setPaymentForm((prev) => ({ ...prev, reference: event.target.value }))} placeholder="Receipt / transfer ref" />
            </Field>
            <Field label="Notes" htmlFor="payment-notes" className="sm:col-span-2">
              <Textarea id="payment-notes" rows={2} value={paymentForm.notes} onChange={(event) => setPaymentForm((prev) => ({ ...prev, notes: event.target.value }))} placeholder="Optional notes" />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPaymentModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save payment</Button>
          </div>
        </form>
      </Modal>

      <Modal open={discountModal} title="Add discount" onClose={() => setDiscountModal(false)}>
        <form onSubmit={saveDiscount} className="space-y-4">
          {discountError && <Alert tone="danger">{discountError}</Alert>}
          <Field label="Student" htmlFor="discount-student" required>
            <Select id="discount-student" value={discountForm.student} onChange={(event) => setDiscountForm((prev) => ({ ...prev, student: event.target.value }))}>
              {students.length === 0 && <option value="">No students</option>}
              {students.map((student) => (
                <option key={student.id} value={student.id}>{student.full_name} — {student.class_name}</option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Label" htmlFor="discount-name">
              <Input id="discount-name" value={discountForm.name} onChange={(event) => setDiscountForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="e.g. Sibling discount" />
            </Field>
            <Field label="Amount (₦)" htmlFor="discount-amount" required>
              <Input id="discount-amount" type="number" min="0" step="0.01" value={discountForm.amount} onChange={(event) => setDiscountForm((prev) => ({ ...prev, amount: event.target.value }))} placeholder="e.g. 5000" />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setDiscountModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Apply discount</Button>
          </div>
        </form>
      </Modal>

      <Modal open={expenseModal} title="Record expense" onClose={() => setExpenseModal(false)}>
        <form onSubmit={saveExpense} className="space-y-4">
          {expenseError && <Alert tone="danger">{expenseError}</Alert>}
          <Field label="Description" htmlFor="expense-description" required>
            <Input id="expense-description" value={expenseForm.description} onChange={(event) => setExpenseForm((prev) => ({ ...prev, description: event.target.value }))} placeholder="e.g. Diesel for generator" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" htmlFor="expense-category">
              <Input id="expense-category" value={expenseForm.category} onChange={(event) => setExpenseForm((prev) => ({ ...prev, category: event.target.value }))} placeholder="e.g. Utilities, Salaries, Repairs" />
            </Field>
            <Field label="Amount (₦)" htmlFor="expense-amount" required>
              <Input id="expense-amount" type="number" min="0" step="0.01" value={expenseForm.amount} onChange={(event) => setExpenseForm((prev) => ({ ...prev, amount: event.target.value }))} placeholder="e.g. 15000" />
            </Field>
            <Field label="Date" htmlFor="expense-date" required>
              <Input id="expense-date" type="date" value={expenseForm.spent_on} max={todayInput()} onChange={(event) => setExpenseForm((prev) => ({ ...prev, spent_on: event.target.value }))} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setExpenseModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save expense</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
