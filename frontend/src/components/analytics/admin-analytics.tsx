'use client';

import Link from 'next/link';

import { Icon } from '@/components/icons';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingBlock,
  Select,
  StatCard,
} from '@/components/ui';
import { formatPercent, paceLabel } from '@/lib/analytics';
import { formatMoney, termLabel } from '@/lib/format';
import type { AdminAnalytics } from '@/lib/types';
import {
  AcademicTrendChart,
  AttendanceTrendChart,
  CollectionsExpensesChart,
  CurriculumProgressBars,
  ExpenseCategoryChart,
  FeeProgressChart,
  GradeDistributionChart,
  OutstandingByClassChart,
  SubjectPerformanceChart,
} from './charts';

export function AdminAnalyticsPanel({
  data,
  loading,
  termValue,
  classValue,
  onTermChange,
  onClassChange,
}: {
  data: AdminAnalytics | null;
  loading: boolean;
  termValue: string;
  classValue: string;
  onTermChange: (value: string) => void;
  onClassChange: (value: string) => void;
}) {
  if (!data) {
    if (loading) return <LoadingBlock label="Loading analytics…" />;
    return (
      <Card>
        <EmptyState
          title="Analytics unavailable"
          description="We could not load the analytics for this view. Use the retry alert above or refresh the page."
        />
      </Card>
    );
  }

  const terms = data.filters.options.terms;
  const classes = data.filters.options.classes;
  const selectedTerm = data.term;
  const scopeLabel = data.filters.class_group?.name || 'All classes';

  if (!selectedTerm) {
    return (
      <Card>
        <EmptyState
          title="No term configured yet"
          description="Create a term to unlock attendance, academic and finance analytics."
          action={
            <Link href="/terms">
              <Button size="sm">Set up terms</Button>
            </Link>
          }
        />
      </Card>
    );
  }

  const finance = data.finance;
  const attendance = data.attendance;
  const academics = data.academics;
  const curriculum = data.curriculum;

  return (
    <div className={loading ? 'space-y-6 opacity-60 transition-opacity' : 'space-y-6'} aria-busy={loading}>
      <Card>
        <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:items-end">
            <div className="min-w-[190px]">
              <label htmlFor="admin-term-filter" className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Term
              </label>
              <Select
                id="admin-term-filter"
                value={termValue || selectedTerm.id}
                onChange={(event) => onTermChange(event.target.value)}
                disabled={loading}
              >
                {terms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {termLabel(term.name)} · {term.academic_year}{term.is_current ? ' (current)' : ''}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-[190px]">
              <label htmlFor="admin-class-filter" className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Class
              </label>
              <Select
                id="admin-class-filter"
                value={classValue}
                onChange={(event) => onClassChange(event.target.value)}
                disabled={loading}
              >
                <option value="">All classes</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone={data.filters.class_filter_active ? 'brand' : 'slate'}>
              {data.filters.class_filter_active ? `Filtered: ${scopeLabel}` : 'School-wide view'}
            </Badge>
            <span>
              {termLabel(selectedTerm.name)} · {selectedTerm.academic_year}
            </span>
          </div>
        </div>
        {data.filters.class_filter_active && (
          <Alert tone="info" className="mx-4 mb-4">
            Student, attendance, academic and fee figures are scoped to {scopeLabel}. Expenses and net
            cash remain school-wide and are not class-allocable.
          </Alert>
        )}
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Fees collected"
          value={formatMoney(finance.collected)}
          hint={
            finance.students_with_fees > 0
              ? `${formatMoney(finance.expected)} expected · ${formatPercent(finance.collection_rate)} collected`
              : 'No compulsory fees assigned for this selection'
          }
          tone="green"
          icon={<Icon name="finance" className="h-5 w-5" />}
        />
        <StatCard
          label="Outstanding debt"
          value={formatMoney(finance.outstanding)}
          hint={`${finance.debtors} debtor${finance.debtors === 1 ? '' : 's'} · ${finance.students_with_fees} student${finance.students_with_fees === 1 ? '' : 's'} billed`}
          tone={Number(finance.outstanding) > 0 ? 'rose' : 'green'}
          icon={<Icon name="clock" className="h-5 w-5" />}
        />
        <StatCard
          label="Expenses (school-wide)"
          value={formatMoney(finance.expenses)}
          hint="School-wide · not class-allocable"
          tone="amber"
          icon={<Icon name="finance" className="h-5 w-5" />}
        />
        <StatCard
          label="Net cash (school-wide)"
          value={formatMoney(finance.net_cash)}
          hint="School-wide collections minus expenses"
          tone={Number(finance.net_cash) >= 0 ? 'brand' : 'rose'}
          icon={<Icon name="scores" className="h-5 w-5" />}
        />
        <StatCard
          label="Average attendance"
          value={formatPercent(attendance.rate)}
          hint={
            attendance.marked > 0
              ? `${attendance.present + attendance.late}/${attendance.marked} marked present/late · ${formatPercent(attendance.completeness)} completeness`
              : `No attendance marked yet · ${attendance.expected > 0 ? `${formatPercent(attendance.completeness)} completeness` : 'no school days elapsed'}`
          }
          tone="brand"
          icon={<Icon name="attendance" className="h-5 w-5" />}
        />
        <StatCard
          label="Current term average"
          value={formatPercent(academics.current_average)}
          hint={
            academics.assessed_students > 0
              ? `${academics.assessed_students} student${academics.assessed_students === 1 ? '' : 's'} assessed`
              : 'No scores entered for this selection'
          }
          tone="green"
          icon={<Icon name="results" className="h-5 w-5" />}
        />
        <StatCard
          label="Year-to-date cumulative"
          value={formatPercent(academics.cumulative_average)}
          hint={
            academics.cumulative_average != null
              ? `Pass ${formatPercent(academics.pass_rate)} · Distinction ${formatPercent(academics.distinction_rate)} (current term)`
              : 'No cumulative score data this academic year'
          }
          tone="brand"
          icon={<Icon name="scores" className="h-5 w-5" />}
        />
        <StatCard
          label="Curriculum coverage"
          value={formatPercent(curriculum.coverage)}
          hint={
            curriculum.subjects_with_plans > 0
              ? `${curriculum.covered_weeks}/${curriculum.planned_weeks} planned weeks covered · ${paceLabel(curriculum.pace)} (week ${curriculum.expected_weeks})`
              : `No curriculum plan generated yet · term is ${curriculum.total_weeks} weeks`
          }
          tone={curriculum.pace === 'behind' ? 'amber' : 'brand'}
          icon={<Icon name="curriculum" className="h-5 w-5" />}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Collections vs expenses"
            subtitle={`Weekly fees collected${data.filters.class_filter_active ? ` (${scopeLabel})` : ' (school-wide)'} against school-wide expenses`}
          />
          <div className="p-4">
            <CollectionsExpensesChart data={finance.trend} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Fee collection progress"
            subtitle={`Collected vs outstanding${data.filters.class_filter_active ? ` · ${scopeLabel}` : ' by class'}`}
          />
          <div className="p-4">
            <FeeProgressChart data={finance.outstanding_by_class} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Outstanding by class"
            subtitle={data.filters.class_filter_active ? `Scoped to ${scopeLabel}` : 'Outstanding balance by class'}
          />
          <div className="p-4">
            <OutstandingByClassChart data={finance.outstanding_by_class} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Weekly attendance trend"
            subtitle="Attendance rate and marking completeness by week"
          />
          <div className="p-4">
            <AttendanceTrendChart data={attendance.weekly} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Academic performance by term"
            subtitle={`Average score across ${selectedTerm.academic_year} · pass mark ${academics.pass_threshold}%`}
          />
          <div className="p-4">
            <AcademicTrendChart data={academics.term_trend} threshold={academics.pass_threshold} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Subject performance"
            subtitle={`Current term average · ${scopeLabel}`}
          />
          <div className="p-4">
            <SubjectPerformanceChart subjects={academics.subjects} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Grade distribution"
            subtitle="Student averages grouped by grade in the selected term"
          />
          <div className="p-4">
            <GradeDistributionChart data={academics.grade_distribution} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Curriculum coverage by subject"
            subtitle={`Covered weeks out of term weeks · pace marker at elapsed week ${curriculum.expected_weeks}`}
          />
          <CurriculumProgressBars subjects={curriculum.by_subject} />
        </Card>

        <Card>
          <CardHeader
            title="Expense categories (school-wide)"
            subtitle="All recorded term expenses by category"
          />
          <div className="p-4">
            <ExpenseCategoryChart data={finance.expense_categories} />
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Class scorecard"
          subtitle={data.filters.class_filter_active ? scopeLabel : 'Compare classes across attendance, academics, fees and curriculum'}
        />
        {data.class_scorecards.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No classes yet. Create classes and register students to populate the scorecard.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Class</th>
                  <th className="px-4 py-3 font-medium">Students</th>
                  <th className="px-4 py-3 font-medium">Attendance</th>
                  <th className="px-4 py-3 font-medium">Current avg</th>
                  <th className="px-4 py-3 font-medium">Cumulative avg</th>
                  <th className="px-4 py-3 font-medium">Fee collection</th>
                  <th className="px-4 py-3 font-medium">Outstanding</th>
                  <th className="px-4 py-3 font-medium">Curriculum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.class_scorecards.map((card) => (
                  <tr key={card.class_group} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-800">
                      <Link href={`/classes/${card.class_group}`} className="hover:text-brand-700">
                        {card.class_name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{card.students}</td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{formatPercent(card.attendance_rate)}</p>
                      <p className="text-xs text-slate-400">{formatPercent(card.attendance_completeness)} marked</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatPercent(card.average_score)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatPercent(card.cumulative_average)}</td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{formatPercent(card.collection_rate)}</p>
                      <p className="text-xs text-slate-400">{formatMoney(card.collected)} of {formatMoney(card.expected)}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{formatMoney(card.outstanding)}</p>
                      <p className="text-xs text-slate-400">{card.debtors} debtor{card.debtors === 1 ? '' : 's'}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{formatPercent(card.curriculum_coverage)}</p>
                      <p className="text-xs text-slate-400">{card.covered_weeks} week{card.covered_weeks === 1 ? '' : 's'} covered</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
