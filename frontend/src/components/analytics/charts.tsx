'use client';

import { clsx } from 'clsx';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import {
  formatCompactMoney,
  formatPercent,
  paceLabel,
} from '@/lib/analytics';
import { formatMoney } from '@/lib/format';
import type {
  AnalyticsAttendanceWeek,
  AnalyticsCurriculumSubject,
  AnalyticsExpenseCategory,
  AnalyticsFinanceTrendPoint,
  AnalyticsGradeCount,
  AnalyticsOutstandingByClass,
  AnalyticsStudentWatch,
  AnalyticsSubjectPerformance,
  AnalyticsTermTrendPoint,
} from '@/lib/types';
import { Badge } from '@/components/ui';

const BRAND = '#4f46e5';
const GREEN = '#16a34a';
const AMBER = '#d97706';
const ROSE = '#dc2626';
const SLATE = '#94a3b8';
const GRID = '#e2e8f0';
const PIE_COLORS = ['#4f46e5', '#0ea5e9', '#16a34a', '#d97706', '#dc2626', '#8b5cf6', '#14b8a6', '#f97316'];

const tooltipStyle = {
  borderRadius: 12,
  border: '1px solid #e2e8f0',
  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
  fontSize: 12,
};

export function ChartEmpty({ label = 'No data for this selection yet.' }: { label?: string }) {
  return (
    <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center text-sm text-slate-500">
      {label}
    </div>
  );
}

export function CollectionsExpensesChart({ data }: { data: AnalyticsFinanceTrendPoint[] }) {
  if (!data.length) return <ChartEmpty label="No weekly collections or expenses recorded for this term." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
          <YAxis
            tickFormatter={(value) => formatCompactMoney(Number(value))}
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            width={54}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => formatMoney(Number(value))}
            labelFormatter={(label) => `Week ${String(label).replace('W', '')}`}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="collected" name="Fees collected" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Line
            type="monotone"
            dataKey="expenses"
            name="Expenses (school-wide)"
            stroke={AMBER}
            strokeWidth={2}
            dot={{ r: 3 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FeeProgressChart({ data }: { data: AnalyticsOutstandingByClass[] }) {
  if (!data.length) return <ChartEmpty label="No classes available to compare fee collection." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            tickFormatter={(value) => formatCompactMoney(Number(value))}
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="class_name"
            width={92}
            tick={{ fontSize: 11, fill: '#475569' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => formatMoney(Number(value))}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="collected" name="Collected" stackId="fees" fill={GREEN} radius={[0, 0, 0, 0]} maxBarSize={22} />
          <Bar dataKey="outstanding" name="Outstanding" stackId="fees" fill="#fda4af" radius={[0, 4, 4, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function OutstandingByClassChart({ data }: { data: AnalyticsOutstandingByClass[] }) {
  const chartData = data.filter((item) => item.outstanding > 0);
  if (!chartData.length) return <ChartEmpty label="No outstanding balances for this selection." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            tickFormatter={(value) => formatCompactMoney(Number(value))}
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="class_name"
            width={92}
            tick={{ fontSize: 11, fill: '#475569' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip contentStyle={tooltipStyle} formatter={(value) => formatMoney(Number(value))} />
          <Bar dataKey="outstanding" name="Outstanding" fill={ROSE} radius={[0, 4, 4, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AttendanceTrendChart({ data }: { data: AnalyticsAttendanceWeek[] }) {
  if (!data.length) return <ChartEmpty label="No school days have elapsed in this term yet." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
          <YAxis
            domain={[0, 100]}
            tickFormatter={(value) => `${Number(value)}%`}
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            width={42}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => (value == null ? '—' : `${Number(value).toFixed(1)}%`)}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <ReferenceLine y={75} stroke={GREEN} strokeDasharray="4 4" strokeOpacity={0.5} />
          <Line
            type="monotone"
            dataKey="rate"
            name="Attendance rate"
            stroke={BRAND}
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="completeness"
            name="Marking completeness"
            stroke={SLATE}
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={false}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AcademicTrendChart({
  data,
  threshold,
}: {
  data: AnalyticsTermTrendPoint[];
  threshold?: number;
}) {
  if (!data.length) return <ChartEmpty label="No assessment data for this academic year yet." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="short_label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
          <YAxis
            domain={[0, 100]}
            tickFormatter={(value) => `${Number(value)}%`}
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            width={42}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value, name) => [
              value == null ? '—' : `${Number(value).toFixed(1)}%`,
              name === 'average' ? 'Average score' : String(name),
            ]}
            labelFormatter={(label) => String(label)}
          />
          {threshold != null && (
            <ReferenceLine y={threshold} stroke={AMBER} strokeDasharray="4 4" strokeOpacity={0.6} />
          )}
          <Line
            type="monotone"
            dataKey="average"
            name="Average score"
            stroke={BRAND}
            strokeWidth={2}
            dot={{ r: 4 }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SubjectPerformanceChart({
  subjects,
  showClass = true,
}: {
  subjects: AnalyticsSubjectPerformance[];
  showClass?: boolean;
}) {
  const chartData = subjects
    .filter((subject) => subject.average !== null)
    .map((subject) => ({
      label: showClass ? `${subject.subject_name} · ${subject.class_name}` : subject.subject_name,
      average: subject.average,
      assessed: subject.assessed,
    }));
  if (!chartData.length) return <ChartEmpty label="No scores entered for this selection yet." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 20, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            domain={[0, 100]}
            tickFormatter={(value) => `${Number(value)}%`}
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="label"
            width={140}
            tick={{ fontSize: 11, fill: '#475569' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => (value == null ? '—' : `${Number(value).toFixed(1)}%`)}
          />
          <Bar dataKey="average" name="Average score" fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function GradeDistributionChart({ data }: { data: AnalyticsGradeCount[] }) {
  if (!data.length) return <ChartEmpty label="No graded student averages yet." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="grade" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={32} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => [`${Number(value)} student${Number(value) === 1 ? '' : 's'}`, 'Students']}
          />
          <Bar dataKey="count" name="Students" fill={AMBER} radius={[4, 4, 0, 0]} maxBarSize={42} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ExpenseCategoryChart({ data }: { data: AnalyticsExpenseCategory[] }) {
  if (!data.length) return <ChartEmpty label="No expenses recorded for this term." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="amount"
            nameKey="category"
            cx="50%"
            cy="50%"
            innerRadius={52}
            outerRadius={82}
            paddingAngle={2}
          >
            {data.map((entry, index) => (
              <Cell key={entry.category} fill={PIE_COLORS[index % PIE_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} formatter={(value) => formatMoney(Number(value))} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

function paceBadgeTone(pace: AnalyticsCurriculumSubject['pace']): 'green' | 'amber' | 'rose' | 'slate' {
  switch (pace) {
    case 'ahead':
    case 'on_track':
      return 'green';
    case 'behind':
      return 'amber';
    default:
      return 'slate';
  }
}

export function CurriculumProgressBars({
  subjects,
  showClass = true,
}: {
  subjects: AnalyticsCurriculumSubject[];
  showClass?: boolean;
}) {
  if (!subjects.length) return <ChartEmpty label="No subjects in this selection." />;
  return (
    <div className="space-y-4 p-5">
      {subjects.map((subject) => {
        const totalWeeks = subject.total_weeks || 0;
        const expectedPct = totalWeeks ? Math.min(100, Math.max(0, (subject.expected_weeks / totalWeeks) * 100)) : 0;
        const coveredPct = subject.coverage != null ? Math.min(100, subject.coverage) : 0;
        const label = showClass ? `${subject.class_name} · ${subject.subject_name}` : subject.subject_name;
        const barColor =
          subject.pace === 'behind'
            ? 'bg-amber-500'
            : subject.pace === 'not_planned'
              ? 'bg-slate-300'
              : 'bg-emerald-500';
        return (
          <div key={subject.class_subject_id}>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-800">{label}</span>
              <span className="flex items-center gap-2 text-xs text-slate-500">
                {subject.coverage != null ? (
                  <span>{formatPercent(subject.coverage)} · {subject.covered_weeks}/{subject.planned_weeks} weeks covered</span>
                ) : (
                  <span>Not planned</span>
                )}
                <Badge tone={paceBadgeTone(subject.pace)}>{paceLabel(subject.pace)}</Badge>
              </span>
            </div>
            <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div className={clsx('h-full rounded-full transition-all', barColor)} style={{ width: `${coveredPct}%` }} />
              {totalWeeks > 0 && subject.expected_weeks > 0 && (
                <div
                  className="absolute inset-y-0 w-0.5 bg-slate-900/70"
                  style={{ left: `${Math.min(99, expectedPct)}%` }}
                  title={`Pace marker: week ${subject.expected_weeks}`}
                />
              )}
            </div>
            <div className="mt-1 flex flex-wrap justify-between gap-1 text-[11px] text-slate-500">
              <span>
                {subject.planned_weeks > 0
                  ? `${subject.covered_weeks} covered of ${subject.total_weeks} term weeks`
                  : 'Generate a curriculum plan to track coverage'}
              </span>
              <span>Pace marker at week {subject.expected_weeks || 0}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CurriculumHeatmap({ subjects }: { subjects: AnalyticsCurriculumSubject[] }) {
  const plannedSubjects = subjects.filter((subject) => subject.planned_weeks > 0);
  if (!subjects.length) return <ChartEmpty label="No subjects in this selection." />;
  if (!plannedSubjects.length) {
    return (
      <ChartEmpty label="No curriculum plan has been generated for these subjects yet. Generate weeks in the Curriculum planner to track coverage." />
    );
  }
  return (
    <div className="p-5">
      <div className="space-y-4">
        {subjects.map((subject) => (
          <div key={subject.class_subject_id}>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-800">
                {subject.class_name} · {subject.subject_name}
              </span>
              <span className="flex items-center gap-2 text-xs text-slate-500">
                {subject.coverage != null ? formatPercent(subject.coverage) : 'Not planned'}
                <Badge tone={paceBadgeTone(subject.pace)}>{paceLabel(subject.pace)}</Badge>
              </span>
            </div>
            {subject.planned_weeks === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500">
                No weeks generated for this subject.
              </p>
            ) : (
              <div className="overflow-x-auto pb-1">
                <div className="flex min-w-max gap-1.5">
                  {subject.weeks.map((week) => (
                    <div
                      key={week.week_number}
                      title={
                        week.exists
                          ? `Week ${week.week_number}${week.is_midterm ? ' (mid-term)' : ''}: ${week.topic || 'No topic'} — ${week.is_covered ? 'Covered' : 'Not covered'}`
                          : `Week ${week.week_number}${week.is_midterm ? ' (mid-term)' : ''}: not planned`
                      }
                      className={clsx(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-[10px] font-medium',
                        week.is_covered && 'border-emerald-600 bg-emerald-500 text-white',
                        !week.is_covered && week.exists && 'border-slate-300 bg-slate-100 text-slate-600',
                        !week.exists && 'border-dashed border-slate-200 bg-white text-slate-300',
                        week.is_midterm && 'ring-2 ring-rose-300 ring-offset-1',
                      )}
                    >
                      {week.week_number}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-emerald-500" /> Covered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-slate-300 bg-slate-100" /> Planned, not covered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-dashed border-slate-200 bg-white" /> Not planned
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm ring-2 ring-rose-300" /> Mid-term week
        </span>
      </div>
    </div>
  );
}

export function AssessmentCompletionChart({ subjects }: { subjects: AnalyticsSubjectPerformance[] }) {
  const chartData = subjects
    .filter((subject) => subject.expected > 0)
    .map((subject) => ({
      label: `${subject.subject_name} · ${subject.class_name}`,
      complete: subject.entered,
      missing: Math.max(0, subject.expected - subject.entered),
      expected: subject.expected,
      completion: subject.completion,
    }));
  if (!chartData.length) return <ChartEmpty label="No expected score cells for this selection yet." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
          <XAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
          <YAxis
            type="category"
            dataKey="label"
            width={150}
            tick={{ fontSize: 11, fill: '#475569' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip contentStyle={tooltipStyle} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="complete" name="Complete entries" stackId="scores" fill={GREEN} maxBarSize={22} />
          <Bar dataKey="missing" name="Missing entries" stackId="scores" fill="#fda4af" radius={[0, 4, 4, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StudentsToWatchTable({ students }: { students: AnalyticsStudentWatch[] }) {
  if (!students.length) {
    return (
      <div className="px-5 py-8 text-center text-sm text-slate-500">
        No students flagged right now. Continue monitoring scores, assessments and attendance.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-5 py-3 font-medium">Student</th>
            <th className="px-4 py-3 font-medium">Class</th>
            <th className="px-4 py-3 font-medium">Average</th>
            <th className="px-4 py-3 font-medium">Attendance</th>
            <th className="px-4 py-3 font-medium">Missing scores</th>
            <th className="px-5 py-3 font-medium">Flags</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {students.map((student) => (
            <tr key={student.student_id} className="hover:bg-slate-50">
              <td className="px-5 py-3">
                <p className="font-medium text-slate-800">{student.name}</p>
                <p className="text-xs text-slate-500">{student.reg_number}</p>
              </td>
              <td className="px-4 py-3 text-slate-600">{student.class_name}</td>
              <td className="px-4 py-3 text-slate-700">{formatPercent(student.average)}</td>
              <td className="px-4 py-3 text-slate-700">{formatPercent(student.attendance_rate)}</td>
              <td className="px-4 py-3 text-slate-700">{student.missing_assessments}</td>
              <td className="px-5 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {student.reasons.map((reason) => (
                    <Badge key={reason} tone="amber">{reason}</Badge>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
