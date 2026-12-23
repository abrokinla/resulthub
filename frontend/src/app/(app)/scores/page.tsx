'use client';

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
import { termLabel } from '@/lib/format';
import type { ClassGroup, ClassSubject, ScoreSheet, Term } from '@/lib/types';

interface EditableRow {
  student_id: string;
  student_name: string;
  reg_number: string;
  ca1: string;
  ca2: string;
  exam: string;
  grade: string | null;
}

function ScoresContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialOffering = searchParams.get('class_subject') || '';
  const initialClass = searchParams.get('class') || '';

  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [offerings, setOfferings] = useState<ClassSubject[]>([]);
  const [termId, setTermId] = useState('');
  const [classFilter, setClassFilter] = useState(initialClass);
  const [offeringId, setOfferingId] = useState(initialOffering);
  const [sheet, setSheet] = useState<ScoreSheet | null>(null);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const sheetRequest = useRef(0);

  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const canEnterModule = isAdmin || hasModule(user, 'results');
  const canAccess = isAdmin || isTeacher || hasModule(user, 'results');

  useEffect(() => {
    if (!user || !canAccess) return;
    let active = true;
    async function loadOptions() {
      setLoading(true);
      try {
        const [termList, classList, offeringList] = await Promise.all([
          api.get<Term[]>('/terms/'),
          api.get<ClassGroup[]>('/classes/'),
          api.get<ClassSubject[]>('/class-subjects/'),
        ]);
        if (!active) return;
        setTerms(termList);
        setClasses(classList);
        setOfferings(offeringList);
        setTermId((prev) => prev || termList.find((term) => term.is_current)?.id || termList[0]?.id || '');
        setOfferingId((prev) => {
          if (prev && offeringList.some((item) => item.id === prev)) return prev;
          const inClass = initialClass ? offeringList.filter((item) => item.class_group === initialClass) : offeringList;
          return inClass[0]?.id || '';
        });
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load score options.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadOptions();
    return () => {
      active = false;
    };
  }, [initialClass, user, canAccess]);

  const appliedQuery = useRef('');
  useEffect(() => {
    if (!initialOffering || offerings.length === 0) return;
    if (appliedQuery.current === initialOffering) return;
    appliedQuery.current = initialOffering;
    if (offerings.some((item) => item.id === initialOffering)) setOfferingId(initialOffering);
  }, [initialOffering, offerings]);

  const filteredOfferings = useMemo(() => {
    let list = offerings;
    if (classFilter) list = list.filter((item) => item.class_group === classFilter);
    if (isTeacher && user) {
      const classMap = new Map(classes.map((item) => [item.id, item]));
      list = list.filter((item) => item.teacher === user.id || classMap.get(item.class_group)?.class_teacher === user.id);
    }
    return list;
  }, [offerings, classFilter, isTeacher, user, classes]);

  useEffect(() => {
    if (!offeringId) return;
    if (!filteredOfferings.some((item) => item.id === offeringId)) {
      setOfferingId(filteredOfferings[0]?.id || '');
    }
  }, [filteredOfferings, offeringId]);

  const selectedOffering = offerings.find((item) => item.id === offeringId) || null;
  const selectedClass = classes.find((item) => item.id === selectedOffering?.class_group) || null;

  const isEditable = useMemo(() => {
    if (!user || !selectedOffering) return false;
    if (canEnterModule) return true;
    if (!isTeacher) return false;
    const secondary = selectedOffering.section.includes('SECONDARY');
    if (secondary) return selectedOffering.teacher === user.id;
    return selectedClass?.class_teacher === user.id;
  }, [user, selectedOffering, selectedClass, canEnterModule, isTeacher]);

  const loadSheet = useCallback(async () => {
    if (!offeringId || !termId) {
      sheetRequest.current += 1;
      setSheet(null);
      setRows([]);
      setLoadingSheet(false);
      return;
    }
    const requestId = ++sheetRequest.current;
    setLoadingSheet(true);
    setError('');
    try {
      const data = await api.get<ScoreSheet>(`/assessment/scores/${qs({ class_subject: offeringId, term: termId })}`);
      if (requestId !== sheetRequest.current) return;
      setSheet(data);
      setRows(
        data.rows.map((row) => ({
          student_id: row.student_id,
          student_name: row.student_name,
          reg_number: row.reg_number,
          ca1: row.ca1 != null ? String(row.ca1) : '',
          ca2: row.ca2 != null ? String(row.ca2) : '',
          exam: row.exam != null ? String(row.exam) : '',
          grade: row.grade,
        })),
      );
    } catch (err) {
      if (requestId !== sheetRequest.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load score sheet.');
      setSheet(null);
      setRows([]);
    } finally {
      if (requestId === sheetRequest.current) setLoadingSheet(false);
    }
  }, [offeringId, termId]);

  useEffect(() => {
    if (canAccess) loadSheet();
  }, [canAccess, loadSheet]);

  function updateRow(studentId: string, field: 'ca1' | 'ca2' | 'exam', value: string) {
    setRows((prev) =>
      prev.map((row) => (row.student_id === studentId ? { ...row, [field]: value, grade: null } : row)),
    );
  }

  function rowTotal(row: EditableRow): string {
    const values = [row.ca1, row.ca2, row.exam].filter((value) => value !== '').map(Number);
    if (values.length === 0 || values.some((value) => Number.isNaN(value))) return '—';
    return values.reduce((sum, value) => sum + value, 0).toFixed(2).replace(/\.00$/, '');
  }

  function validateRow(row: EditableRow): string | null {
    if (!sheet) return null;
    const checks: [string, string, number][] = [
      [row.ca1, 'CA1', sheet.max_scores.ca1],
      [row.ca2, 'CA2', sheet.max_scores.ca2],
      [row.exam, 'Exam', sheet.max_scores.exam],
    ];
    for (const [raw, label, max] of checks) {
      if (raw === '') continue;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0 || value > max) {
        return `${row.student_name}: ${label} must be between 0 and ${max}.`;
      }
    }
    return null;
  }

  async function saveScores() {
    if (!offeringId || !termId || !sheet) return;
    setError('');
    setNotice('');
    if (!isEditable) {
      setError('You do not have permission to enter scores for this subject.');
      return;
    }
    for (const row of rows) {
      const validationError = validateRow(row);
      if (validationError) {
        setError(validationError);
        return;
      }
    }
    setSaving(true);
    try {
      const payloadRows = rows.map((row) => ({
        student_id: row.student_id,
        ca1: row.ca1 === '' ? null : Number(row.ca1),
        ca2: row.ca2 === '' ? null : Number(row.ca2),
        exam: row.exam === '' ? null : Number(row.exam),
      }));
      await api.put('/assessment/scores/bulk/', {
        class_subject: offeringId,
        term: termId,
        rows: payloadRows,
      });
      setNotice('Scores saved successfully.');
      await loadSheet();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save scores.');
    } finally {
      setSaving(false);
    }
  }

  if (!canAccess) {
    return (
      <div>
        <PageHeader title="Score Entry" />
        <Alert tone="warning">Score entry is limited to school admins, teachers and authorised staff.</Alert>
      </div>
    );
  }

  if (loading) return <LoadingBlock label="Loading score entry…" />;

  const selectedTerm = terms.find((term) => term.id === termId);

  return (
    <div>
      <PageHeader
        title="Score Entry"
        subtitle="Enter CA1, CA2 and examination scores. In secondary classes, subject teachers record scores for students offering their subject."
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      {terms.length === 0 ? (
        <Card><EmptyState title="No terms available" description="Create a term before entering scores." /></Card>
      ) : offerings.length === 0 ? (
        <Card><EmptyState title="No subjects assigned" description="Ask your school admin to create classes and add subject offerings." /></Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <div className="grid gap-4 p-5 md:grid-cols-3">
              <Field label="Academic term" htmlFor="scores-term">
                <Select id="scores-term" value={termId} onChange={(event) => setTermId(event.target.value)}>
                  {terms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {termLabel(term.name)} · {term.academic_year}{term.is_current ? ' (Current)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              {!isTeacher && (
                <Field label="Class filter" htmlFor="scores-class">
                  <Select id="scores-class" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
                    <option value="">All classes</option>
                    {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </Select>
                </Field>
              )}
              <Field label="Subject offering" htmlFor="scores-offering">
                <Select id="scores-offering" value={offeringId} onChange={(event) => setOfferingId(event.target.value)}>
                  {filteredOfferings.length === 0 && <option value="">No subjects found</option>}
                  {filteredOfferings.map((item) => (
                    <option key={item.id} value={item.id}>{item.class_name} — {item.subject_name}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>

          {loadingSheet ? (
            <LoadingBlock label="Loading score sheet…" />
          ) : !sheet ? (
            <Card><EmptyState title="Select a term and subject offering" description="Choose a class subject above to view or enter scores." /></Card>
          ) : (
            <Card>
              <CardHeader
                title={`${sheet.class_subject.class_name} — ${sheet.class_subject.subject_name}`}
                subtitle={`${selectedTerm ? `${termLabel(selectedTerm.name)} · ${selectedTerm.academic_year}` : ''} · Subject teacher: ${sheet.class_subject.teacher_name || 'Unassigned'} · Max CA1 ${sheet.max_scores.ca1}, CA2 ${sheet.max_scores.ca2}, Exam ${sheet.max_scores.exam}`}
                action={!isEditable ? <Badge tone="slate">Read only</Badge> : <Badge tone="green">Editable</Badge>}
              />
              {!isEditable && (
                <div className="border-b border-slate-100 px-5 py-3">
                  <Alert tone="info">
                    {isTeacher
                      ? 'Only the assigned subject teacher can enter scores for secondary classes. Nursery and primary scores are entered by the class teacher.'
                      : 'You can view this score sheet but do not have permission to edit it.'}
                  </Alert>
                </div>
              )}
              {rows.length === 0 ? (
                <EmptyState title="No eligible students" description="Register active students in this class (and, for secondary classes, enrol them in this subject) to enter scores." />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-100 text-sm">
                      <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-medium">Student</th>
                          <th className="px-4 py-3 font-medium">CA1 <span className="font-normal normal-case text-slate-400">/{sheet.max_scores.ca1}</span></th>
                          <th className="px-4 py-3 font-medium">CA2 <span className="font-normal normal-case text-slate-400">/{sheet.max_scores.ca2}</span></th>
                          <th className="px-4 py-3 font-medium">Exam <span className="font-normal normal-case text-slate-400">/{sheet.max_scores.exam}</span></th>
                          <th className="px-4 py-3 font-medium">Total <span className="font-normal normal-case text-slate-400">/{sheet.max_scores.total}</span></th>
                          <th className="px-4 py-3 font-medium">Grade</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rows.map((row) => (
                          <tr key={row.student_id} className="hover:bg-slate-50/60">
                            <td className="px-5 py-3">
                              <p className="font-medium text-slate-900">{row.student_name}</p>
                              <p className="text-xs text-slate-500">{row.reg_number}</p>
                            </td>
                            {(['ca1', 'ca2', 'exam'] as const).map((field) => (
                              <td key={field} className="px-4 py-2">
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  step="0.01"
                                  min={0}
                                  max={sheet.max_scores[field]}
                                  disabled={!isEditable}
                                  value={row[field]}
                                  onChange={(event) => updateRow(row.student_id, field, event.target.value)}
                                  aria-label={`${row.student_name} ${field.toUpperCase()}`}
                                  className="w-24"
                                  placeholder="—"
                                />
                              </td>
                            ))}
                            <td className="px-4 py-3 font-semibold text-slate-900">{rowTotal(row)}</td>
                            <td className="px-4 py-3">
                              {row.grade ? <Badge tone={row.grade === 'F' ? 'rose' : row.grade === 'A' ? 'green' : 'brand'}>{row.grade}</Badge> : <span className="text-slate-400">—</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4">
                    <p className="text-xs text-slate-500">Leave a score blank if not assessed yet. Scores must stay within the configured maximums.</p>
                    {isEditable && (
                      <Button onClick={saveScores} loading={saving}>
                        <Icon name="check" className="h-4 w-4" />
                        Save scores
                      </Button>
                    )}
                  </div>
                </>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

export default function ScoresPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Loading score entry…" />}>
      <ScoresContent />
    </Suspense>
  );
}
