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
  Modal,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui';
import { api, downloadFile, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { termLabel } from '@/lib/format';
import type { ClassGroup, ClassSubject, CurriculumWeek, Question, Term } from '@/lib/types';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

interface QuestionFormState {
  curriculum_week: string;
  question_text: string;
  options: string[];
  correct_index: number;
  image_url: string;
}

const emptyQuestionForm: QuestionFormState = {
  curriculum_week: '',
  question_text: '',
  options: ['', '', '', ''],
  correct_index: 0,
  image_url: '',
};

function QuestionsContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialOffering = searchParams.get('class_subject') || '';
  const initialWeek = searchParams.get('week') || '';

  const [terms, setTerms] = useState<Term[]>([]);
  const [offerings, setOfferings] = useState<ClassSubject[]>([]);
  const [termId, setTermId] = useState('');
  const [offeringId, setOfferingId] = useState(initialOffering);
  const [weekFilter, setWeekFilter] = useState(initialWeek);
  const [weeks, setWeeks] = useState<CurriculumWeek[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [search, setSearch] = useState('');
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const questionsRequest = useRef(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Question | null>(null);
  const [form, setForm] = useState<QuestionFormState>(emptyQuestionForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [paperTitle, setPaperTitle] = useState('Midterm Examination');
  const [paperCount, setPaperCount] = useState(20);
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [preview, setPreview] = useState<Question[]>([]);
  const [previewError, setPreviewError] = useState('');

  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const canAccess = isAdmin || isTeacher || hasModule(user, 'questionbank') || hasModule(user, 'academics');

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
        if (active) setError(err instanceof Error ? err.message : 'Unable to load question bank options.');
      } finally {
        if (active) setLoadingOptions(false);
      }
    }
    loadOptions();
    return () => {
      active = false;
    };
  }, [user, canAccess]);

  const appliedOffering = useRef('');
  useEffect(() => {
    if (!initialOffering || offerings.length === 0 || appliedOffering.current === initialOffering) return;
    appliedOffering.current = initialOffering;
    if (offerings.some((item) => item.id === initialOffering)) setOfferingId(initialOffering);
  }, [initialOffering, offerings]);

  const appliedWeek = useRef('');
  useEffect(() => {
    if (!initialWeek || weeks.length === 0 || appliedWeek.current === initialWeek) return;
    appliedWeek.current = initialWeek;
    if (weeks.some((week) => week.id === initialWeek)) setWeekFilter(initialWeek);
  }, [initialWeek, weeks]);

  const loadWeeksAndQuestions = useCallback(async () => {
    if (!offeringId || !termId) {
      questionsRequest.current += 1;
      setWeeks([]);
      setQuestions([]);
      setLoadingQuestions(false);
      return;
    }
    const requestId = ++questionsRequest.current;
    setLoadingQuestions(true);
    setError('');
    try {
      const [weekList, questionList] = await Promise.all([
        api.get<CurriculumWeek[]>(`/curriculum/weeks/${qs({ class_subject: offeringId, term: termId })}`),
        api.get<Question[]>(
          `/curriculum/questions/${qs({ class_subject: offeringId, term: termId, week: weekFilter, search })}`,
        ),
      ]);
      if (requestId !== questionsRequest.current) return;
      setWeeks([...weekList].sort((a, b) => a.week_number - b.week_number));
      setQuestions(questionList);
    } catch (err) {
      if (requestId !== questionsRequest.current) return;
      setWeeks([]);
      setQuestions([]);
      setError(err instanceof Error ? err.message : 'Unable to load questions.');
    } finally {
      if (requestId === questionsRequest.current) setLoadingQuestions(false);
    }
  }, [offeringId, termId, weekFilter, search]);

  useEffect(() => {
    const timer = setTimeout(loadWeeksAndQuestions, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [loadWeeksAndQuestions, search]);

  useEffect(() => {
    if (weekFilter && weeks.length > 0 && !weeks.some((week) => week.id === weekFilter)) {
      setWeekFilter('');
    }
  }, [weeks, weekFilter]);

  useEffect(() => {
    setPreview([]);
    setPreviewError('');
  }, [offeringId, termId]);

  const selectedOffering = offerings.find((item) => item.id === offeringId) || null;
  const selectedTerm = terms.find((term) => term.id === termId) || null;
  const weekMap = useMemo(() => new Map(weeks.map((week) => [week.id, week])), [weeks]);

  function openAddModal() {
    setEditing(null);
    setForm({
      ...emptyQuestionForm,
      curriculum_week: weekFilter || weeks[0]?.id || '',
      options: ['', '', '', ''],
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(question: Question) {
    setEditing(question);
    setForm({
      curriculum_week: question.curriculum_week,
      question_text: question.question_text,
      options: question.options.length >= 4 ? [...question.options] : [...question.options, ...Array(4 - question.options.length).fill('')],
      correct_index: question.correct_index,
      image_url: question.image_url || '',
    });
    setFormError('');
    setModalOpen(true);
  }

  function updateOption(index: number, value: string) {
    setForm((prev) => ({ ...prev, options: prev.options.map((option, idx) => (idx === index ? value : option)) }));
  }

  function addOption() {
    setForm((prev) => (prev.options.length >= 8 ? prev : { ...prev, options: [...prev.options, ''] }));
  }

  function removeOption(index: number) {
    setForm((prev) => {
      if (prev.options.length <= 4) return prev;
      const options = prev.options.filter((_, idx) => idx !== index);
      let correct = prev.correct_index;
      if (index === prev.correct_index) correct = 0;
      else if (index < prev.correct_index) correct -= 1;
      return { ...prev, options, correct_index: correct };
    });
  }

  async function saveQuestion(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!form.curriculum_week) {
      setFormError('Select the curriculum week for this question.');
      return;
    }
    if (!form.question_text.trim()) {
      setFormError('Question text is required.');
      return;
    }
    if (form.options.length < 4) {
      setFormError('At least 4 options are required.');
      return;
    }
    if (form.options.some((option) => !option.trim())) {
      setFormError('All options must be filled in.');
      return;
    }
    if (form.correct_index < 0 || form.correct_index >= form.options.length) {
      setFormError('Choose the correct answer.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        curriculum_week: form.curriculum_week,
        question_text: form.question_text.trim(),
        options: form.options.map((option) => option.trim()),
        correct_index: form.correct_index,
        image_url: form.image_url.trim() || null,
      };
      if (editing) {
        await api.patch(`/curriculum/questions/${editing.id}/`, payload);
        setNotice('Question updated.');
      } else {
        await api.post('/curriculum/questions/', payload);
        setNotice('Question added to the bank.');
      }
      setModalOpen(false);
      await loadWeeksAndQuestions();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save question.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteQuestion(question: Question) {
    if (!window.confirm('Delete this question from the question bank?')) return;
    try {
      await api.delete(`/curriculum/questions/${question.id}/`);
      setNotice('Question deleted.');
      await loadWeeksAndQuestions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete question.');
    }
  }

  async function previewRandom() {
    if (!offeringId || !termId) return;
    setPreviewError('');
    setPreview([]);
    if (!Number.isInteger(paperCount) || paperCount < 1) {
      setPreviewError('Enter a whole number of at least 1 question.');
      return;
    }
    setPreviewing(true);
    try {
      const data = await api.get<{ count: number; questions: Question[] }>(
        `/curriculum/questions/random/${qs({ class_subject: offeringId, term: termId, count: paperCount, mode: 'random' })}`,
      );
      setPreview(data.questions || []);
      if ((data.questions || []).length === 0) setPreviewError('No questions in the bank yet for this class and term. Add questions or generate weeks first.');
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to select random questions.');
      setPreview([]);
    } finally {
      setPreviewing(false);
    }
  }

  async function exportWord(mode: 'random' | 'all') {
    if (!offeringId || !termId) return;
    setPreviewError('');
    if (!paperTitle.trim()) {
      setPreviewError('Enter a paper title for the Word document.');
      return;
    }
    if (mode === 'random' && (!Number.isInteger(paperCount) || paperCount < 1)) {
      setPreviewError('Enter a whole number of at least 1 question for random selection.');
      return;
    }
    setExporting(true);
    try {
      const path = `/curriculum/export/${qs({
        class_subject: offeringId,
        term: termId,
        count: mode === 'random' ? paperCount : 0,
        mode,
        title: paperTitle.trim(),
        answers: includeAnswers ? 1 : 0,
      })}`;
      await downloadFile(path, `${paperTitle.trim().replace(/\s+/g, '_')}.docx`);
      setNotice(mode === 'random' ? 'Random paper exported as an editable Word document.' : 'All questions exported as an editable Word document.');
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to export Word document.');
    } finally {
      setExporting(false);
    }
  }

  if (!canAccess) {
    return (
      <div>
        <PageHeader title="Question Bank" />
        <Alert tone="warning">Question bank access is available to teachers and authorised staff.</Alert>
      </div>
    );
  }

  if (loadingOptions) return <LoadingBlock label="Loading question bank…" />;

  return (
    <div>
      <PageHeader
        title="Question Bank"
        subtitle="Build CBT-ready questions per week, select random questions for midterm and terminal exams, and export editable Word papers."
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      {terms.length === 0 ? (
        <Card><EmptyState title="No terms available" description="Create a term before building question banks." /></Card>
      ) : offerings.length === 0 ? (
        <Card><EmptyState title="No subject offerings assigned" description="You need a class subject assignment (subject teacher or class teacher) to use the question bank." /></Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Academic term" htmlFor="questions-term">
                <Select id="questions-term" value={termId} onChange={(event) => setTermId(event.target.value)}>
                  {terms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {termLabel(term.name)} · {term.academic_year}{term.is_current ? ' (Current)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Class & subject" htmlFor="questions-offering">
                <Select id="questions-offering" value={offeringId} onChange={(event) => setOfferingId(event.target.value)}>
                  {offerings.map((item) => (
                    <option key={item.id} value={item.id}>{item.class_name} — {item.subject_name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Week filter" htmlFor="questions-week">
                <Select id="questions-week" value={weekFilter} onChange={(event) => setWeekFilter(event.target.value)}>
                  <option value="">All weeks</option>
                  {weeks.map((week) => (
                    <option key={week.id} value={week.id}>Week {week.week_number}{week.topic ? ` — ${week.topic}` : ''}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>

          {weeks.length === 0 && !loadingQuestions && (
            <Alert tone="warning" title="No curriculum weeks yet">
              Generate the weekly plan first so each question can be linked to a week.{' '}
              <Link href={`/curriculum?class_subject=${offeringId}`} className="font-semibold underline">Open curriculum planner</Link>
            </Alert>
          )}

          <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
            <Card>
              <CardHeader
                title={`Questions${selectedOffering ? ` — ${selectedOffering.class_name} · ${selectedOffering.subject_name}` : ''}`}
                subtitle={`${questions.length} question${questions.length === 1 ? '' : 's'}${weekFilter && weekMap.get(weekFilter) ? ` in Week ${weekMap.get(weekFilter)?.week_number}` : ''}${selectedTerm ? ` · ${termLabel(selectedTerm.name)} ${selectedTerm.academic_year}` : ''}`}
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-44">
                      <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search questions…" className="pl-9" />
                    </div>
                    <Button size="sm" onClick={openAddModal} disabled={weeks.length === 0}>
                      <Icon name="plus" className="h-4 w-4" />Add question
                    </Button>
                  </div>
                }
              />
              {loadingQuestions ? (
                <LoadingBlock label="Loading questions…" />
              ) : questions.length === 0 ? (
                <EmptyState
                  title={weeks.length === 0 ? 'Generate curriculum weeks first' : 'No questions yet'}
                  description={
                    weeks.length === 0
                      ? 'Questions are organised under curriculum weeks for each term. Generate weeks in the curriculum planner, then add questions here.'
                      : 'Add CBT questions with at least 4 options, one correct answer and an optional image.'
                  }
                  action={
                    weeks.length === 0 ? (
                      <Link href={`/curriculum?class_subject=${offeringId}`}><Button>Open curriculum planner</Button></Link>
                    ) : (
                      <Button onClick={openAddModal}>Add first question</Button>
                    )
                  }
                />
              ) : (
                <div className="divide-y divide-slate-100">
                  {questions.map((question, index) => {
                    const week = weekMap.get(question.curriculum_week);
                    return (
                      <div key={question.id} className="p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-600">{index + 1}</span>
                            {week ? (
                              <Badge tone={week.is_covered ? 'green' : 'slate'}>Week {week.week_number}{week.topic ? ` · ${week.topic}` : ''}</Badge>
                            ) : (
                              <Badge tone="slate">Week {question.week_number ?? '—'}</Badge>
                            )}
                            {week?.question_count != null && <Badge tone="brand">CBT ready</Badge>}
                          </div>
                          <div className="flex gap-1">
                            <Button variant="ghost" size="sm" onClick={() => openEditModal(question)}><Icon name="edit" className="h-3.5 w-3.5" />Edit</Button>
                            <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" onClick={() => deleteQuestion(question)}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
                          </div>
                        </div>
                        <p className="mt-3 font-medium text-slate-900">{question.question_text}</p>
                        {question.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={question.image_url} alt="Question illustration" className="mt-3 max-h-48 rounded-lg border border-slate-200 object-contain" />
                        )}
                        <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                          {question.options.map((option, optionIndex) => {
                            const correct = optionIndex === question.correct_index;
                            return (
                              <div
                                key={`${question.id}-${optionIndex}`}
                                className={
                                  correct
                                    ? 'flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm text-emerald-900'
                                    : 'flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-1.5 text-sm text-slate-700'
                                }
                              >
                                <span className="text-xs font-semibold">{LETTERS[optionIndex] || optionIndex + 1}.</span>
                                <span className="min-w-0 flex-1">{option}</span>
                                {correct && <Icon name="check" className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <div className="space-y-5">
              <Card>
                <CardHeader
                  title="Random paper builder"
                  subtitle="Select random questions for midterm or terminal examinations and export an editable Word document."
                />
                <div className="space-y-4 p-5">
                  {previewError && <Alert tone="danger">{previewError}</Alert>}
                  <Field label="Paper title" htmlFor="paper-title" required>
                    <Input id="paper-title" value={paperTitle} onChange={(event) => setPaperTitle(event.target.value)} placeholder="e.g. Midterm Examination" />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-slate-600">Quick paper type</p>
                      <div className="flex flex-wrap gap-1.5">
                        <Button variant={paperTitle === 'Midterm Examination' ? 'soft' : 'secondary'} size="sm" onClick={() => setPaperTitle('Midterm Examination')}>Midterm</Button>
                        <Button variant={paperTitle === 'Terminal Examination' ? 'soft' : 'secondary'} size="sm" onClick={() => setPaperTitle('Terminal Examination')}>Terminal</Button>
                      </div>
                    </div>
                    <Field label="Number of questions" htmlFor="paper-count">
                      <Input id="paper-count" type="number" min={1} max={200} value={paperCount} onChange={(event) => setPaperCount(Number(event.target.value))} />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-brand-600" checked={includeAnswers} onChange={(event) => setIncludeAnswers(event.target.checked)} />
                    Include answer key in Word export
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={previewRandom} loading={previewing} disabled={!offeringId || !termId || previewing || exporting}>
                      Preview random selection
                    </Button>
                    <Button onClick={() => exportWord('random')} loading={exporting} disabled={!offeringId || !termId || previewing || exporting}>
                      <Icon name="download" className="h-4 w-4" />Export random Word
                    </Button>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => exportWord('all')} disabled={!offeringId || !termId || previewing || exporting}>
                    <Icon name="download" className="h-3.5 w-3.5" />Export all questions (Word)
                  </Button>
                  <p className="text-xs text-slate-500">
                    Random selection picks from all questions in this class subject for the selected term. If fewer questions exist than requested, all available questions are included. The exported .docx is fully editable in Microsoft Word.
                  </p>
                </div>
              </Card>

              {preview.length > 0 && (
                <Card>
                  <CardHeader
                    title="Random preview"
                    subtitle={`${preview.length} question${preview.length === 1 ? '' : 's'} selected for “${paperTitle}”`}
                    action={<Badge tone="brand">{selectedTerm ? `${termLabel(selectedTerm.name)} ${selectedTerm.academic_year}` : ''}</Badge>}
                  />
                  <div className="max-h-[560px] space-y-4 overflow-y-auto p-5">
                    {preview.map((question, index) => (
                      <div key={question.id} className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                        <p className="text-xs font-semibold text-slate-500">Question {index + 1}</p>
                        <p className="mt-1 text-sm font-medium text-slate-900">{question.question_text}</p>
                        {question.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={question.image_url} alt="Question illustration" className="mt-2 max-h-32 rounded border border-slate-200 object-contain" />
                        )}
                        <ol className="mt-2 space-y-1 text-sm text-slate-700">
                          {question.options.map((option, optionIndex) => (
                            <li key={optionIndex} className={optionIndex === question.correct_index ? 'font-medium text-emerald-800' : ''}>
                              {LETTERS[optionIndex]}. {option}
                              {optionIndex === question.correct_index && ' ✓'}
                            </li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit question' : 'Add question'} onClose={() => setModalOpen(false)} size="lg">
        <form onSubmit={saveQuestion} className="space-y-4">
          {formError && <Alert tone="danger">{formError}</Alert>}
          <Field label="Curriculum week" htmlFor="question-week" required>
            <Select id="question-week" value={form.curriculum_week} onChange={(event) => setForm((prev) => ({ ...prev, curriculum_week: event.target.value }))}>
              <option value="">Select a week</option>
              {weeks.map((week) => (
                <option key={week.id} value={week.id}>
                  Week {week.week_number}{week.topic ? ` — ${week.topic}` : ''}{week.is_covered ? ' (covered)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Question text" htmlFor="question-text" required>
            <Textarea id="question-text" rows={3} value={form.question_text} onChange={(event) => setForm((prev) => ({ ...prev, question_text: event.target.value }))} placeholder="Type the question…" />
          </Field>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-700">Options <span className="text-rose-500">*</span></p>
                <p className="text-xs text-slate-500">At least 4 options. Select the radio button beside the correct answer.</p>
              </div>
              <Button variant="secondary" size="sm" onClick={addOption} disabled={form.options.length >= 8}>
                <Icon name="plus" className="h-3.5 w-3.5" />Add option
              </Button>
            </div>
            <div className="space-y-2">
              {form.options.map((option, index) => (
                <div key={index} className="flex items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5" title="Correct answer">
                    <input
                      type="radio"
                      name="correct-option"
                      className="h-4 w-4 accent-emerald-600"
                      checked={form.correct_index === index}
                      onChange={() => setForm((prev) => ({ ...prev, correct_index: index }))}
                      aria-label={`Option ${LETTERS[index]} is correct`}
                    />
                    <span className="w-5 text-xs font-semibold text-slate-500">{LETTERS[index]}.</span>
                  </label>
                  <Input
                    value={option}
                    onChange={(event) => updateOption(index, event.target.value)}
                    placeholder={`Option ${LETTERS[index]}`}
                    aria-label={`Option ${LETTERS[index]}`}
                  />
                  {form.options.length > 4 && (
                    <button type="button" onClick={() => removeOption(index)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove option ${LETTERS[index]}`}>
                      <Icon name="close" className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Correct answer: <span className="font-semibold text-emerald-700">Option {LETTERS[form.correct_index]}</span>
            </p>
          </div>

          <Field label="Image URL (optional)" htmlFor="question-image" hint="Paste a public image link (for example a Cloudinary URL).">
            <Input id="question-image" type="url" value={form.image_url} onChange={(event) => setForm((prev) => ({ ...prev, image_url: event.target.value }))} placeholder="https://…" />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save changes' : 'Add question'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function QuestionsPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Loading question bank…" />}>
      <QuestionsContent />
    </Suspense>
  );
}
