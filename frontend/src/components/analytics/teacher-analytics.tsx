'use client';

import Link from 'next/link';

import { Icon } from '@/components/icons';
import {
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
import { termLabel } from '@/lib/format';
import type { TeacherAnalytics } from '@/lib/types';
import {
  AcademicTrendChart,
  AssessmentCompletionChart,
  AttendanceTrendChart,
  CurriculumHeatmap,
  CurriculumProgressBars,
  GradeDistributionChart,
  StudentsToWatchTable,
  SubjectPerformanceChart,
} from './charts';

export function TeacherAnalyticsPanel({
  data,
  loading,
  termValue,
  classValue,
  subjectValue,
  onTermChange,
  onClassChange,
  onSubjectChange,
}: {
  data: TeacherAnalytics | null;
  loading: boolean;
  termValue: string;
  classValue: string;
  subjectValue: string;
  onTermChange: (value: string) => void;
  onClassChange: (value: string) => void;
  onSubjectChange: (value: string) => void;
}) {
  if (!data) {
    if (loading) return <LoadingBlock label="Loading your teaching analytics…" />;
    return (
      <Card>
        <EmptyState
          title="Analytics unavailable"
          description="We could not load your teaching analytics for this view. Refresh the page to try again."
        />
      </Card>
    );
  }

  const terms = data.filters.options.terms;
  const classes = data.filters.options.classes;
  const selectedTerm = data.term;
  const subjectOptions = data.filters.options.class_subjects.filter(
    (subject) => !classValue || subject.class_group === classValue,
  );

  if (!selectedTerm) {
    return (
      <Card>
        <EmptyState
          title="No term configured yet"
          description="Once your school admin sets up a term, your class performance, attendance and curriculum analytics will appear here."
        />
      </Card>
    );
  }

  const academics = data.academics;
  const attendance = data.attendance;
  const curriculum = data.curriculum;
  const attentionCount = data.students_to_watch.length;
  const scopeParts = [
    data.filters.class_group ? data.filters.class_group.name : null,
    data.filters.class_subject ? data.filters.class_subject.subject_name : null,
  ].filter(Boolean);

  return (
    <div className={loading ? 'space-y-6 opacity-60 transition-opacity' : 'space-y-6'} aria-busy={loading}>
      <Card>
        <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:items-end">
            <div className="min-w-[170px]">
              <label htmlFor="teacher-term-filter" className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Term
              </label>
              <Select
                id="teacher-term-filter"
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
            <div className="min-w-[170px]">
              <label htmlFor="teacher-class-filter" className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Class
              </label>
              <Select
                id="teacher-class-filter"
                value={classValue}
                onChange={(event) => onClassChange(event.target.value)}
                disabled={loading}
              >
                <option value="">All my classes</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}{item.is_class_teacher ? ' (class teacher)' : ''}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-[200px] sm:col-span-2 lg:col-span-1">
              <label htmlFor="teacher-subject-filter" className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Subject
              </label>
              <Select
                id="teacher-subject-filter"
                value={subjectValue}
                onChange={(event) => onSubjectChange(event.target.value)}
                disabled={loading || subjectOptions.length === 0}
              >
                <option value="">All my subjects</option>
                {subjectOptions.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.subject_name} · {subject.class_name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone={scopeParts.length ? 'brand' : 'slate'}>
              {scopeParts.length ? `Filtered: ${scopeParts.join(' · ')}` : 'All assigned classes & subjects'}
            </Badge>
            <span>
              {termLabel(selectedTerm.name)} · {selectedTerm.academic_year}
            </span>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Students"
          value={data.overview.students}
          hint={`${data.overview.assigned_classes} assigned class${data.overview.assigned_classes === 1 ? '' : 'es'} · ${data.overview.assigned_subjects} subject${data.overview.assigned_subjects === 1 ? '' : 's'}`}
          tone="brand"
          icon={<Icon name="students" className="h-5 w-5" />}
        />
        <StatCard
          label="Average score"
          value={formatPercent(academics.average_score)}
          hint={
            academics.assessed_students > 0
              ? `${academics.assessed_students} student${academics.assessed_students === 1 ? '' : 's'} assessed in your subjects`
              : 'No scores entered in your subjects yet'
          }
          tone="green"
          icon={<Icon name="results" className="h-5 w-5" />}
        />
        <StatCard
          label="Assessment entry"
          value={formatPercent(academics.assessment_completion)}
          hint={
            academics.expected_cells > 0
              ? `${academics.entered_cells}/${academics.expected_cells} score entries complete`
              : 'No students in the selected subjects yet'
          }
          tone="brand"
          icon={<Icon name="scores" className="h-5 w-5" />}
        />
        <StatCard
          label="Attendance rate"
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
        <StatCard
          label="Students needing attention"
          value={attentionCount}
          hint={
            attentionCount > 0
              ? 'Below pass mark, missing scores or attendance below 75%'
              : 'No students currently flagged'
          }
          tone={attentionCount > 0 ? 'amber' : 'green'}
          icon={<Icon name="warning" className="h-5 w-5" />}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Curriculum coverage heatmap"
            subtitle={`Each square is one term week · pace marker at elapsed week ${curriculum.expected_weeks} of ${curriculum.total_weeks}`}
            action={
              <Link href="/curriculum">
                <Button variant="soft" size="sm">Open curriculum planner</Button>
              </Link>
            }
          />
          <CurriculumHeatmap subjects={curriculum.by_subject} />
        </Card>

        <Card>
          <CardHeader
            title="Subject progress"
            subtitle="Covered share of term weeks with current-week pace marker"
          />
          <CurriculumProgressBars subjects={curriculum.by_subject} />
        </Card>

        <Card>
          <CardHeader
            title="Assessment completion"
            subtitle="Complete score entries vs expected student-subject cells"
          />
          <div className="p-4">
            <AssessmentCompletionChart subjects={academics.subjects} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Subject performance"
            subtitle="Current term average in your assigned subjects"
          />
          <div className="p-4">
            <SubjectPerformanceChart subjects={academics.subjects} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Grade distribution"
            subtitle="Student averages grouped by grade in your subjects"
          />
          <div className="p-4">
            <GradeDistributionChart data={academics.grade_distribution} />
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
            title="Performance by term"
            subtitle={`Average score across ${selectedTerm.academic_year} · pass mark ${academics.pass_threshold}%`}
          />
          <div className="p-4">
            <AcademicTrendChart data={academics.term_trend} threshold={academics.pass_threshold} />
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Students to watch"
          subtitle="Students with low averages, missing assessments or attendance below 75%"
          action={
            attentionCount > 0 ? (
              <Badge tone="amber">{attentionCount} flagged</Badge>
            ) : (
              <Badge tone="green">All clear</Badge>
            )
          }
        />
        <StudentsToWatchTable students={data.students_to_watch} />
      </Card>
    </div>
  );
}
