'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import { Icon } from '@/components/icons';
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
  PageHeader,
  Select,
} from '@/components/ui';
import { api, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { formatDate, formatDateTime, termLabel } from '@/lib/format';
import type { ClassGroup, ClassSubject, CurriculumWeek, Term } from '@/lib/types';

function CurriculumContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialOffering = searchParams.get('class_subject') || '';

  const [terms, setTerms] = useState<Term[]>([]);
  const [offerings, setOfferings] = useState<ClassSubject[]>([]);
  const [termId, setTermId] = useState('');
  const [offeringId, setOfferingId] = useState(initialOffering);
  const [weeks, setWeeks] = useState<CurriculumWeek[]>([]);
  const [topics, setTopics] = useState<Record<string, string>>({});
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingWeeks, setLoadingWeeks] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const weeksRequest = useRef(0);

  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const canAccess = isAdmin || isTeacher || hasModule(user, 'academics') || hasModule(user, 'questionbank');

  useEffect(() => {
    if (!user || !canAccess) return;
    const currentUser = user;
    let active = true;
    async function loadOptions() {
      setLoadingOptions(true);
      try {
        const [termList, classList, offeringList] = await Promise.all([
          api.get<Term[]>('/terms/'),
          api.get<ClassGroup[]>('/classes/'),
          api.get<ClassSubject[]>('/class-subjects/'),
        ]);
        if (!active) return;
        const classMap = new Map(classList.map((item) => [item.id, item]));
        const allowed =
          currentUser.role === 'TEACHER'
            ? offeringList.filter(
                (item) => item.teacher === currentUser.id || classMap.get(item.class_group)?.class_teacher === currentUser.id,
              )
            : offeringList;
        setTerms(termList);
        setOfferings(allowed);
        setTermId((prev) => prev || termList.find((term) => term.is_current)?.id || termList[0]?.id || '');
        setOfferingId((prev) => (prev && allowed.some((item) => item.id === prev) ? prev : allowed[0]?.id || ''));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load curriculum options.');
      } finally {
        if (active) setLoadingOptions(false);
      }
    }
    loadOptions();
    return () => {
      active = false;
    };
  }, [user, canAccess]);

  const appliedQuery = useRef('');
  useEffect(() => {
    if (!initialOffering || offerings.length === 0 || appliedQuery.current === initialOffering) return;
    appliedQuery.current = initialOffering;
    if (offerings.some((item) => item.id === initialOffering)) setOfferingId(initialOffering);
  }, [initialOffering, offerings]);

  const loadWeeks = useCallback(async () => {
    if (!offeringId || !termId) {
      weeksRequest.current += 1;
      setWeeks([]);
      setLoadingWeeks(false);
      return;
    }
    const requestId = ++weeksRequest.current;
    setLoadingWeeks(true);
    setError('');
    try {
      const data = await api.get<CurriculumWeek[]>(`/curriculum/weeks/${qs({ class_subject: offeringId, term: termId })}`);
      if (requestId !== weeksRequest.current) return;
      const sorted = [...data].sort((a, b) => a.week_number - b.week_number);
      setWeeks(sorted);
      setTopics(Object.fromEntries(sorted.map((week) => [week.id, week.topic || ''])));
    } catch (err) {
      if (requestId !== weeksRequest.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load curriculum weeks.');
      setWeeks([]);
    } finally {
      if (requestId === weeksRequest.current) setLoadingWeeks(false);
    }
  }, [offeringId, termId]);

  useEffect(() => {
    loadWeeks();
  }, [loadWeeks]);

  const selectedTerm = terms.find((term) => term.id === termId) || null;
  const selectedOffering = offerings.find((item) => item.id === offeringId) || null;

  const termWeeksMap = useMemo(() => {
    const map = new Map<number, Term['weeks'][number]>();
    for (const week of selectedTerm?.weeks || []) map.set(week.number, week);
    return map;
  }, [selectedTerm]);

  const coveredCount = weeks.filter((week) => week.is_covered).length;

  async function generateWeeks() {
    if (!offeringId || !termId) return;
    setGenerating(true);
    setError('');
    try {
      await api.post('/curriculum/weeks/generate/', { class_subject: offeringId, term: termId });
      setNotice('Term weeks generated. Add a topic for each week and mark topics as covered.');
      await loadWeeks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate weeks.');
    } finally {
      setGenerating(false);
    }
  }

  async function saveTopic(week: CurriculumWeek) {
    const topic = topics[week.id] ?? '';
    if (topic === (week.topic || '')) return;
    setSavingId(week.id);
    setError('');
    try {
      const updated = await api.patch<CurriculumWeek>(`/curriculum/weeks/${week.id}/`, { topic });
      setWeeks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(`Week ${week.week_number} topic saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save topic.');
    } finally {
      setSavingId(null);
    }
  }

  async function toggleCovered(week: CurriculumWeek) {
    setTogglingId(week.id);
    setError('');
    try {
      const updated = await api.post<CurriculumWeek>(`/curriculum/weeks/${week.id}/toggle-covered/`);
      setWeeks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(updated.is_covered ? `Week ${week.week_number} marked as covered.` : `Week ${week.week_number} marked as not covered.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update coverage.');
    } finally {
      setTogglingId(null);
    }
  }

  if (!canAccess) {
    return (
      <div>
        <PageHeader title="Curriculum" />
        <Alert tone="warning">Curriculum planning is available to teachers and authorised staff.</Alert>
      </div>
    );
  }

  if (loadingOptions) return <LoadingBlock label="Loading curriculum planner…" />;

  return (
    <div>
      <PageHeader
        title="Curriculum Planner"
        subtitle="Plan weekly topics for each term and mark topics covered. Mid-term week is highlighted automatically."
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      {terms.length === 0 ? (
        <Card><EmptyState title="No terms available" description="Create a term before planning the curriculum." /></Card>
      ) : offerings.length === 0 ? (
        <Card><EmptyState title="No subject offerings assigned" description="Curriculum planning is available for subjects you teach or for your class as class teacher." /></Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Academic term" htmlFor="curriculum-term">
                <Select id="curriculum-term" value={termId} onChange={(event) => setTermId(event.target.value)}>
                  {terms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {termLabel(term.name)} · {term.academic_year}{term.is_current ? ' (Current)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Class & subject" htmlFor="curriculum-offering">
                <Select id="curriculum-offering" value={offeringId} onChange={(event) => setOfferingId(event.target.value)}>
                  {offerings.length === 0 && <option value="">No subjects available</option>}
                  {offerings.map((item) => (
                    <option key={item.id} value={item.id}>{item.class_name} — {item.subject_name}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>

          {loadingWeeks ? (
            <LoadingBlock label="Loading weekly plan…" />
          ) : !selectedOffering ? (
            <Card><EmptyState title="Select a class subject" description="Choose a term and class subject to view its weekly plan." /></Card>
          ) : weeks.length === 0 ? (
            <Card>
              <EmptyState
                title="No weekly plan yet"
                description={`Generate ${selectedTerm?.total_weeks || ''} weeks from the term dates for ${selectedOffering.class_name} — ${selectedOffering.subject_name}.`}
                action={<Button onClick={generateWeeks} loading={generating}><Icon name="plus" className="h-4 w-4" />Generate term weeks</Button>}
              />
            </Card>
          ) : (
            <Card>
              <CardHeader
                title={`${selectedOffering.class_name} — ${selectedOffering.subject_name}`}
                subtitle={`${coveredCount} of ${weeks.length} weeks marked covered${selectedTerm ? ` · ${termLabel(selectedTerm.name)} ${selectedTerm.academic_year}` : ''}`}
                action={
                  <div className="flex items-center gap-2">
                    <Link href={`/questions?class_subject=${selectedOffering.id}&term=${termId}`}>
                      <Button variant="secondary" size="sm"><Icon name="questions" className="h-4 w-4" />Question bank</Button>
                    </Link>
                    <Button variant="soft" size="sm" onClick={() => window.print()}><Icon name="download" className="h-4 w-4" />Print plan</Button>
                  </div>
                }
              />
              <div className="divide-y divide-slate-100">
                {weeks.map((week) => {
                  const metaWeek = termWeeksMap.get(week.week_number);
                  const midterm = metaWeek?.is_midterm || selectedTerm?.mid_term_week === week.week_number;
                  return (
                    <div
                      key={week.id}
                      className={
                        midterm
                          ? 'border-l-4 border-rose-500 bg-rose-50/70 px-5 py-4'
                          : 'border-l-4 border-transparent px-5 py-4'
                      }
                      aria-label={midterm ? `Week ${week.week_number}, mid-term week` : `Week ${week.week_number}`}
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <div className={midterm ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700' : 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600'}>
                            <span className="text-sm font-semibold">{week.week_number}</span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className={midterm ? 'text-sm font-semibold text-rose-800' : 'text-sm font-semibold text-slate-800'}>
                                Week {week.week_number}
                              </p>
                              {midterm && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800 ring-1 ring-inset ring-rose-300" aria-label="Mid-term week, automatically calculated">
                                  <Icon name="warning" className="h-3.5 w-3.5" />Mid-term · auto-calculated
                                </span>
                              )}
                              {week.is_covered ? (
                                <Badge tone="green"><Icon name="check" className="h-3.5 w-3.5" />Covered</Badge>
                              ) : (
                                <Badge tone="slate">Not covered</Badge>
                              )}
                              {week.question_count > 0 && <Badge tone="brand">{week.question_count} question{week.question_count === 1 ? '' : 's'}</Badge>}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {metaWeek ? `${formatDate(metaWeek.start_date)} – ${formatDate(metaWeek.end_date)}` : 'Outside term date range'}
                              {week.is_covered && week.covered_at ? ` · Covered ${formatDateTime(week.covered_at)}` : ''}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <Input
                                value={topics[week.id] ?? ''}
                                onChange={(event) => setTopics((prev) => ({ ...prev, [week.id]: event.target.value }))}
                                onBlur={() => saveTopic(week)}
                                placeholder="Enter the topic for this week…"
                                aria-label={`Topic for week ${week.week_number}`}
                                className="min-w-[220px] max-w-md"
                              />
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => saveTopic(week)}
                                loading={savingId === week.id}
                                disabled={topics[week.id] === (week.topic || '')}
                              >
                                Save topic
                              </Button>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-end">
                          <Button
                            variant={week.is_covered ? 'secondary' : 'primary'}
                            size="sm"
                            onClick={() => toggleCovered(week)}
                            loading={togglingId === week.id}
                          >
                            <Icon name="check" className="h-3.5 w-3.5" />
                            {week.is_covered ? 'Mark not covered' : 'Mark covered'}
                          </Button>
                          <Link href={`/questions?class_subject=${selectedOffering.id}&term=${termId}&week=${week.id}`}>
                            <Button variant="ghost" size="sm"><Icon name="questions" className="h-3.5 w-3.5" />Questions ({week.question_count})</Button>
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                Mid-term week: {selectedTerm?.mid_term_week || '—'} · {selectedTerm ? formatDate(selectedTerm.mid_term_date) : ''}. Topics are saved automatically when you leave the field or press Enter.
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

export default function CurriculumPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Loading curriculum planner…" />}>
      <CurriculumContent />
    </Suspense>
  );
}
