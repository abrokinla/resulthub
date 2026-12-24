'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { Icon } from '@/components/icons';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { computeTermMeta, defaultAcademicYear, formatDate, termLabel } from '@/lib/format';
import type { Term } from '@/lib/types';

const emptyForm = {
  name: 'FIRST' as Term['name'],
  academic_year: defaultAcademicYear(),
  start_date: '',
  end_date: '',
  is_current: false,
};

export default function TermsPage() {
  const { user } = useAuth();
  const [terms, setTerms] = useState<Term[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Term | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const isAdmin = user?.role === 'ADMIN';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<Term[]>('/terms/');
      setTerms(data);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load terms.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) load();
    else setLoading(false);
  }, [isAdmin, load]);

  const meta = useMemo(() => computeTermMeta(form.start_date, form.end_date), [form.start_date, form.end_date]);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, is_current: terms.length === 0 });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(term: Term) {
    setEditing(term);
    setForm({
      name: term.name,
      academic_year: term.academic_year,
      start_date: term.start_date,
      end_date: term.end_date,
      is_current: term.is_current,
    });
    setFormError('');
    setModalOpen(true);
  }

  async function saveTerm(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!form.academic_year.trim() || !form.start_date || !form.end_date) {
      setFormError('Academic year, start date and end date are required.');
      return;
    }
    if (form.start_date >= form.end_date) {
      setFormError('End date must be after the start date.');
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form, academic_year: form.academic_year.trim() };
      if (editing) await api.patch(`/terms/${editing.id}/`, payload);
      else await api.post('/terms/', payload);
      setModalOpen(false);
      setNotice(editing ? 'Term updated.' : 'Term created.');
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save term.');
    } finally {
      setSaving(false);
    }
  }

  async function setCurrent(term: Term) {
    try {
      await api.post(`/terms/${term.id}/set-current/`);
      setNotice(`${termLabel(term.name)} ${term.academic_year} is now the current term.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update current term.');
    }
  }

  async function removeTerm(term: Term) {
    if (term.is_current) {
      setError('Set another term as current before deleting this term.');
      return;
    }
    if (!window.confirm(`Delete ${termLabel(term.name)} ${term.academic_year}? This permanently removes the term and any attendance, scores, results, curriculum and finance records recorded for it. This cannot be undone.`)) return;
    setError('');
    setNotice('');
    try {
      await api.delete(`/terms/${term.id}/`);
      setNotice('Term deleted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete term.');
    }
  }

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title="Terms" />
        <Alert tone="warning">Only school administrators can manage terms.</Alert>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Terms"
        subtitle="Set term dates and choose the active term. Mid-term dates are calculated automatically."
        actions={<Button onClick={openCreate}><Icon name="plus" className="h-4 w-4" />Add term</Button>}
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      {loading ? (
        <LoadingBlock label="Loading terms…" />
      ) : terms.length === 0 ? (
        <Card><EmptyState title="No terms yet" description="Create your first academic term to start tracking attendance, curriculum and results." action={<Button onClick={openCreate}>Add term</Button>} /></Card>
      ) : (
        <div className="space-y-5">
          {terms.map((term) => (
            <Card key={term.id} className={term.is_current ? 'ring-1 ring-brand-200' : undefined}>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">{termLabel(term.name)} · {term.academic_year}</h2>
                    {term.is_current && <Badge tone="brand">Current term</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    {formatDate(term.start_date)} – {formatDate(term.end_date)} · {term.total_weeks} weeks
                  </p>
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-800 ring-1 ring-inset ring-rose-200" aria-label={`Mid-term week ${term.mid_term_week} on ${term.mid_term_date}, automatically calculated`}>
                    <Icon name="warning" className="h-3.5 w-3.5" />
                    Mid-term: Week {term.mid_term_week} · {formatDate(term.mid_term_date)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!term.is_current && (
                    <Button variant="secondary" size="sm" onClick={() => setCurrent(term)}>Set current</Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => openEdit(term)}><Icon name="edit" className="h-3.5 w-3.5" />Edit</Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={term.is_current}
                    title={term.is_current ? 'Set another term as current before deleting this term' : undefined}
                    onClick={() => removeTerm(term)}
                    className="text-rose-600 hover:bg-rose-50"
                  ><Icon name="trash" className="h-3.5 w-3.5" />Delete</Button>
                </div>
              </div>
              <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-4">
                {term.weeks.map((week) => (
                  <div
                    key={week.number}
                    className={
                      week.is_midterm
                        ? 'rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-rose-900'
                        : 'rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-slate-600'
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-semibold ${week.is_midterm ? 'text-rose-800' : 'text-slate-700'}`}>Week {week.number}</span>
                      {week.is_midterm && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700">
                          <Icon name="warning" className="h-3.5 w-3.5" />Mid-term
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{formatDate(week.start_date)} – {formatDate(week.end_date)}</p>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit term' : 'Add term'} onClose={() => setModalOpen(false)} size="lg">
        <form onSubmit={saveTerm} className="space-y-5">
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Term" htmlFor="term-name" required>
              <Select id="term-name" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value as Term['name'] }))}>
                <option value="FIRST">First Term</option>
                <option value="SECOND">Second Term</option>
                <option value="THIRD">Third Term</option>
              </Select>
            </Field>
            <Field label="Academic year" htmlFor="term-year" required>
              <Input id="term-year" value={form.academic_year} onChange={(event) => setForm((prev) => ({ ...prev, academic_year: event.target.value }))} placeholder="2026/2027" />
            </Field>
            <Field label="Start date" htmlFor="term-start" required>
              <Input id="term-start" type="date" value={form.start_date} onChange={(event) => setForm((prev) => ({ ...prev, start_date: event.target.value }))} />
            </Field>
            <Field label="End date" htmlFor="term-end" required>
              <Input id="term-end" type="date" value={form.end_date} onChange={(event) => setForm((prev) => ({ ...prev, end_date: event.target.value }))} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 accent-brand-600"
              checked={form.is_current}
              disabled={!!editing?.is_current}
              onChange={(event) => setForm((prev) => ({ ...prev, is_current: event.target.checked }))}
            />
            Make this the current term
          </label>
          {editing?.is_current && (
            <p className="text-xs text-slate-500">This is the current term. Set another term as current before changing this.</p>
          )}

          {meta && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800">Auto-calculated calendar</p>
                <Badge tone="slate">{meta.totalWeeks} weeks</Badge>
              </div>
              <div className="mb-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-900" aria-label={`Mid-term week ${meta.midTermWeek} on ${meta.midTermDate}`}>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Icon name="warning" className="h-4 w-4" />Mid-term · Week {meta.midTermWeek} · {formatDate(meta.midTermDate)}
                </span>
                <p className="mt-0.5 text-xs text-slate-600">Auto-calculated from the middle of the term. Changes whenever the dates change.</p>
              </div>
              <div className="grid max-h-52 gap-1.5 overflow-y-auto sm:grid-cols-2">
                {meta.weeks.map((week) => (
                  <div key={week.number} className={week.isMidterm ? 'flex items-center justify-between rounded-md bg-rose-100/70 px-2.5 py-1.5 text-xs text-rose-800' : 'flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs text-slate-500'}>
                    <span className="flex items-center gap-1 font-medium">
                      {week.isMidterm && <Icon name="warning" className="h-3 w-3" />}
                      Week {week.number}
                    </span>
                    <span>{formatDate(week.startDate)} – {formatDate(week.endDate)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save changes' : 'Create term'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
