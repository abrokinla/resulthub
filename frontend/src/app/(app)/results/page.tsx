'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import { Icon } from '@/components/icons';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  LoadingBlock,
  PageHeader,
  Select,
  StatCard,
} from '@/components/ui';
import { api, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { formatDate, formatDateTime, sectionLabel, termLabel } from '@/lib/format';
import type { ClassGroup, ClassResults, ResultStudent, Term } from '@/lib/types';

function gradeTone(grade: string | null): 'green' | 'brand' | 'amber' | 'rose' | 'slate' {
  if (!grade) return 'slate';
  if (grade === 'A') return 'green';
  if (grade === 'B' || grade === 'C') return 'brand';
  if (grade === 'D' || grade === 'E') return 'amber';
  return 'rose';
}

function StudentResultCard({ student, index }: { student: ResultStudent; index: number }) {
  return (
    <div className="break-inside-avoid rounded-xl border border-slate-200 bg-white p-4 print:mb-4 print:break-inside-avoid print:border-slate-300">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-sm font-bold text-brand-700">
            {student.position ?? index + 1}
          </div>
          <div>
            <p className="font-semibold text-slate-900">{student.name}</p>
            <p className="text-xs text-slate-500">{student.reg_number}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-lg bg-slate-50 px-2.5 py-1 font-medium text-slate-700">
            Total: {student.total_score ?? '—'}
          </span>
          <span className="rounded-lg bg-slate-50 px-2.5 py-1 font-medium text-slate-700">
            Average: {student.average != null ? `${student.average}%` : '—'}
          </span>
          <Badge tone={gradeTone(student.grade)}>{student.grade || '—'}</Badge>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3 font-medium">Subject</th>
              <th className="px-2 py-2 text-right font-medium">CA1</th>
              <th className="px-2 py-2 text-right font-medium">CA2</th>
              <th className="px-2 py-2 text-right font-medium">Exam</th>
              <th className="px-2 py-2 text-right font-medium">Total</th>
              <th className="pl-2 py-2 text-right font-medium">Grade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {student.subjects.map((subject) => (
              <tr key={subject.class_subject_id}>
                <td className="py-1.5 pr-3 font-medium text-slate-800">{subject.subject_name}</td>
                <td className="px-2 py-1.5 text-right text-slate-600">{subject.ca1 ?? '—'}</td>
                <td className="px-2 py-1.5 text-right text-slate-600">{subject.ca2 ?? '—'}</td>
                <td className="px-2 py-1.5 text-right text-slate-600">{subject.exam ?? '—'}</td>
                <td className="px-2 py-1.5 text-right font-semibold text-slate-900">{subject.total ?? '—'}</td>
                <td className="pl-2 py-1.5 text-right">
                  {subject.grade ? (
                    <span className={subject.grade === 'F' ? 'font-semibold text-rose-600' : 'font-semibold text-slate-800'}>{subject.grade}</span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultsContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialClass = searchParams.get('class_group') || '';

  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [termId, setTermId] = useState('');
  const [classId, setClassId] = useState(initialClass);
  const [results, setResults] = useState<ClassResults | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingResults, setLoadingResults] = useState(false);
  const [error, setError] = useState('');
  const resultsRequest = useRef(0);

  const isStudent = user?.role === 'STUDENT';
  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const canView = isStudent || isAdmin || (isTeacher && !!user) || hasModule(user, 'results');

  useEffect(() => {
    if (!user || !canView) return;
    const currentUser = user;
    let active = true;
    async function loadOptions() {
      setLoadingOptions(true);
      try {
        const termList = await api.get<Term[]>('/terms/');
        if (!active) return;
        setTerms(termList);
        setTermId((prev) => prev || termList.find((term) => term.is_current)?.id || termList[0]?.id || '');
        if (!isStudent) {
          const classList = await api.get<ClassGroup[]>('/classes/');
          if (!active) return;
          const allowed = currentUser.role === 'TEACHER' ? classList.filter((item) => item.class_teacher === currentUser.id) : classList;
          setClasses(allowed);
          setClassId((prev) => (prev && allowed.some((item) => item.id === prev) ? prev : allowed[0]?.id || ''));
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load result options.');
      } finally {
        if (active) setLoadingOptions(false);
      }
    }
    loadOptions();
    return () => {
      active = false;
    };
  }, [user, canView, isStudent]);

  const appliedQuery = useRef('');
  useEffect(() => {
    if (!initialClass || classes.length === 0 || appliedQuery.current === initialClass) return;
    appliedQuery.current = initialClass;
    if (classes.some((item) => item.id === initialClass)) setClassId(initialClass);
  }, [initialClass, classes]);

  const loadResults = useCallback(async () => {
    if (!user || !canView || !termId) return;
    const requestId = ++resultsRequest.current;
    if (isStudent) {
      setLoadingResults(true);
      setError('');
      try {
        const data = await api.get<ClassResults>(`/assessment/results/my/${qs({ term: termId })}`);
        if (requestId !== resultsRequest.current) return;
        setResults(data);
      } catch (err) {
        if (requestId !== resultsRequest.current) return;
        setError(err instanceof Error ? err.message : 'Unable to load your result.');
        setResults(null);
      } finally {
        if (requestId === resultsRequest.current) setLoadingResults(false);
      }
      return;
    }
    if (!classId) {
      setResults(null);
      setLoadingResults(false);
      return;
    }
    setLoadingResults(true);
    setError('');
    try {
      const data = await api.get<ClassResults>(`/assessment/results/${qs({ class_group: classId, term: termId })}`);
      if (requestId !== resultsRequest.current) return;
      setResults(data);
    } catch (err) {
      if (requestId !== resultsRequest.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load class results.');
      setResults(null);
    } finally {
      if (requestId === resultsRequest.current) setLoadingResults(false);
    }
  }, [user, canView, termId, classId, isStudent]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const sortedStudents = useMemo(() => {
    if (!results) return [];
    return [...results.students].sort((a, b) => {
      if (a.position != null && b.position != null) return a.position - b.position;
      if (a.position != null) return -1;
      if (b.position != null) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [results]);

  const summary = useMemo(() => {
    const scored = sortedStudents.filter((student) => student.average != null);
    if (scored.length === 0) return { average: '—', highest: '—', scored: 0 };
    const average = scored.reduce((sum, student) => sum + (student.average || 0), 0) / scored.length;
    const highest = Math.max(...scored.map((student) => student.average || 0));
    return { average: `${average.toFixed(2)}%`, highest: `${highest.toFixed(2)}%`, scored: scored.length };
  }, [sortedStudents]);

  const term = terms.find((item) => item.id === termId) || null;
  const hasAnyScores = sortedStudents.some((student) => student.subjects.some((subject) => subject.total != null));

  if (!canView) {
    return (
      <div>
        <PageHeader title="Results" />
        <Alert tone="warning">You do not have access to results.</Alert>
      </div>
    );
  }

  if (loadingOptions) return <LoadingBlock label="Loading results…" />;

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title={isStudent ? 'My Results' : 'Results'}
          subtitle={isStudent ? 'View your termly result and subject breakdown.' : 'Computed termly results with totals, averages, positions and grades.'}
          actions={
            results && hasAnyScores ? (
              <Button variant="secondary" onClick={() => window.print()}>
                <Icon name="download" className="h-4 w-4" />
                Print / save PDF
              </Button>
            ) : undefined
          }
        />

        {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

        <Card className="mb-5">
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Academic term" htmlFor="results-term">
              <Select id="results-term" value={termId} onChange={(event) => setTermId(event.target.value)}>
                {terms.map((item) => (
                  <option key={item.id} value={item.id}>
                    {termLabel(item.name)} · {item.academic_year}{item.is_current ? ' (Current)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            {!isStudent && (
              <Field label="Class" htmlFor="results-class">
                <Select id="results-class" value={classId} onChange={(event) => setClassId(event.target.value)}>
                  {classes.length === 0 && <option value="">No classes available</option>}
                  {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
            )}
          </div>
        </Card>
      </div>

      {loadingResults ? (
        <LoadingBlock label="Calculating results…" />
      ) : isStudent && terms.length === 0 ? (
        <Card><EmptyState title="No term set" description="Results will be available once your school sets up a term and enters scores." /></Card>
      ) : !isStudent && classes.length === 0 ? (
        <Card>
          <EmptyState
            title="No classes to show"
            description={isTeacher ? 'Results are available for classes where you are the class teacher.' : 'Create a class and assign a class teacher first.'}
          />
        </Card>
      ) : !results ? (
        <Card><EmptyState title="Select a class and term" description="Choose a class and academic term to view computed results." /></Card>
      ) : (
        <>
          <div className="mb-5 hidden print:block">
            <h1 className="text-xl font-bold text-slate-900">{user?.school?.name}</h1>
            <p className="text-sm text-slate-600">
              {results.class_group.name} · {termLabel(results.term.name)} {results.term.academic_year}
            </p>
            <p className="text-xs text-slate-500">Generated {formatDateTime(new Date().toISOString())}</p>
          </div>

          <div className="print:hidden">
            <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Class" value={results.class_group.name} hint={sectionLabel(results.class_group.section)} tone="brand" icon={<Icon name="classes" className="h-5 w-5" />} />
              <StatCard label="Students" value={results.students.length} icon={<Icon name="students" className="h-5 w-5" />} />
              <StatCard label="Class average" value={summary.average} hint={`${summary.scored} scored`} tone="green" icon={<Icon name="scores" className="h-5 w-5" />} />
              <StatCard label="Highest average" value={summary.highest} tone="amber" icon={<Icon name="results" className="h-5 w-5" />} />
            </div>
            <Card className="mb-5">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">{results.class_group.name} — {termLabel(results.term.name)} {results.term.academic_year}</p>
                  <p className="text-xs text-slate-500">{results.subjects.length} subject{results.subjects.length === 1 ? '' : 's'} · Scores are combined into totals, averages and positions.</p>
                </div>
                {term && (
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 ring-1 ring-inset ring-rose-200">
                    <Icon name="warning" className="h-3.5 w-3.5" />
                    Mid-term: {formatDate(term.mid_term_date)}
                  </span>
                )}
              </div>
            </Card>
          </div>

          {!hasAnyScores ? (
            <Card>
              <EmptyState
                title="No scores recorded yet"
                description="Once teachers enter CA and exam scores, computed results will appear here automatically."
                action={<span className="text-xs text-slate-500">Tip: use Score Entry to add scores.</span>}
              />
            </Card>
          ) : (
            <div className="space-y-4 print:space-y-0">
              {sortedStudents.map((student, index) => (
                <StudentResultCard key={student.student_id} student={student} index={index} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ResultsPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Loading results…" />}>
      <ResultsContent />
    </Suspense>
  );
}
