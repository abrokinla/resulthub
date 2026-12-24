'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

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
} from '@/components/ui';
import { api } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import type { ClassSubject, Subject } from '@/lib/types';

export default function SubjectsPage() {
  const { user } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [offerings, setOfferings] = useState<ClassSubject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Subject | null>(null);
  const [form, setForm] = useState({ name: '', code: '' });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const canManage = user?.role === 'ADMIN' || hasModule(user, 'academics');

  const load = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    try {
      const [subjectList, offeringList] = await Promise.all([
        api.get<Subject[]>('/subjects/'),
        api.get<ClassSubject[]>('/class-subjects/'),
      ]);
      setSubjects(subjectList);
      setOfferings(offeringList);
      setError('');
    } catch (err) {
      setSubjects([]);
      setOfferings([]);
      setError(err instanceof Error ? err.message : 'Unable to load subjects.');
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    load();
  }, [load, canManage]);

  const offeringCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const offering of offerings) {
      map.set(offering.subject, (map.get(offering.subject) || 0) + 1);
    }
    return map;
  }, [offerings]);

  const filteredSubjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return subjects;
    return subjects.filter((item) => item.name.toLowerCase().includes(query) || item.code.toLowerCase().includes(query));
  }, [subjects, search]);

  function openCreate() {
    setEditing(null);
    setForm({ name: '', code: '' });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(subject: Subject) {
    setEditing(subject);
    setForm({ name: subject.name, code: subject.code || '' });
    setFormError('');
    setModalOpen(true);
  }

  async function saveSubject(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!form.name.trim()) {
      setFormError('Subject name is required.');
      return;
    }
    setSaving(true);
    try {
      const payload = { name: form.name.trim(), code: form.code.trim() };
      if (editing) await api.patch(`/subjects/${editing.id}/`, payload);
      else await api.post('/subjects/', payload);
      setModalOpen(false);
      setNotice(editing ? 'Subject updated.' : 'Subject created. Add it to classes from each class page.');
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save subject.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteSubject(subject: Subject) {
    const offered = offeringCounts.get(subject.id) || 0;
    if (offered > 0) {
      setError(`Remove ${subject.name} from ${offered} class offering${offered === 1 ? '' : 's'} before deleting it.`);
      return;
    }
    if (!window.confirm(`Delete ${subject.name}? This cannot be undone.`)) return;
    setError('');
    setNotice('');
    try {
      await api.delete(`/subjects/${subject.id}/`);
      setNotice('Subject deleted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete subject. It may still be offered by a class.');
    }
  }

  if (!canManage) {
    return (
      <div>
        <PageHeader title="Subjects" />
        <Alert tone="warning">The subject catalogue is available to school admins and authorised academic staff.</Alert>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Subjects"
        subtitle="Create each subject once, then offer it across classes and assign subject teachers."
        actions={canManage ? <Button onClick={openCreate}><Icon name="plus" className="h-4 w-4" />New subject</Button> : undefined}
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      <div className="space-y-5">
        <Card>
          <CardHeader
            title="Subject catalogue"
            subtitle={`${subjects.length} subject${subjects.length === 1 ? '' : 's'} shared across the school`}
            action={
              <div className="relative w-56">
                <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search subjects…" className="pl-9" />
              </div>
            }
          />
          {loading ? (
            <LoadingBlock label="Loading subjects…" />
          ) : filteredSubjects.length === 0 ? (
            <EmptyState
              title={subjects.length === 0 ? 'No subjects yet' : 'No subjects match your search'}
              description={subjects.length === 0 ? 'Create subjects like Mathematics, English Language or Basic Science.' : 'Try a different search term.'}
              action={canManage && subjects.length === 0 ? <Button onClick={openCreate}>Create first subject</Button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Subject</th>
                    <th className="px-5 py-3 font-medium">Code</th>
                    <th className="px-5 py-3 font-medium">Offered in</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSubjects.map((subject) => (
                    <tr key={subject.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 font-medium text-slate-900">{subject.name}</td>
                      <td className="px-5 py-3 text-slate-600">{subject.code || <span className="text-slate-400">—</span>}</td>
                      <td className="px-5 py-3">
                        <Badge tone={offeringCounts.get(subject.id) ? 'brand' : 'slate'}>
                          {offeringCounts.get(subject.id) || 0} class{offeringCounts.get(subject.id) === 1 ? '' : 'es'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1">
                          {canManage && (
                            <>
                              <Button variant="ghost" size="sm" onClick={() => openEdit(subject)}><Icon name="edit" className="h-3.5 w-3.5" />Edit</Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-rose-600 hover:bg-rose-50"
                                disabled={!!offeringCounts.get(subject.id)}
                                title={offeringCounts.get(subject.id) ? 'Remove this subject from its class offerings first' : undefined}
                                onClick={() => deleteSubject(subject)}
                              >
                                <Icon name="trash" className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Class offerings"
            subtitle="Subjects offered by each class and the assigned subject teacher."
          />
          {offerings.length === 0 ? (
            <EmptyState title="No class offerings yet" description="Open a class and add subjects to it." action={<Link href="/classes"><Button variant="soft">Go to classes</Button></Link>} />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Class</th>
                    <th className="px-5 py-3 font-medium">Subject</th>
                    <th className="px-5 py-3 font-medium">Subject teacher</th>
                    <th className="px-5 py-3 font-medium">Students</th>
                    <th className="px-5 py-3 text-right font-medium">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {offerings.map((offering) => (
                    <tr key={offering.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 font-medium text-slate-900">{offering.class_name}</td>
                      <td className="px-5 py-3 text-slate-700">{offering.subject_name}</td>
                      <td className="px-5 py-3 text-slate-700">{offering.teacher_name || <span className="text-slate-400">Unassigned</span>}</td>
                      <td className="px-5 py-3 text-slate-700">{offering.student_count}</td>
                      <td className="px-5 py-3 text-right">
                        <Link href={`/classes/${offering.class_group}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
                          Class <Icon name="chevron" className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Modal open={modalOpen} title={editing ? 'Edit subject' : 'New subject'} onClose={() => setModalOpen(false)}>
        <form onSubmit={saveSubject} className="space-y-4">
          {formError && <Alert tone="danger">{formError}</Alert>}
          <Field label="Subject name" htmlFor="subject-name" required>
            <Input id="subject-name" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="e.g. Mathematics" />
          </Field>
          <Field label="Subject code" htmlFor="subject-code" hint="Optional short code, e.g. MTH">
            <Input id="subject-code" value={form.code} onChange={(event) => setForm((prev) => ({ ...prev, code: event.target.value }))} placeholder="MTH" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save changes' : 'Create subject'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
