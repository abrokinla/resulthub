'use client';

import Link from 'next/link';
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
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { sectionLabel } from '@/lib/format';
import type { ClassGroup, User } from '@/lib/types';

const SECTIONS: ClassGroup['section'][] = ['NURSERY', 'PRIMARY', 'JUNIOR_SECONDARY', 'SENIOR_SECONDARY'];

const sectionTone: Record<string, 'green' | 'brand' | 'amber' | 'slate'> = {
  NURSERY: 'amber',
  PRIMARY: 'green',
  JUNIOR_SECONDARY: 'brand',
  SENIOR_SECONDARY: 'slate',
};

const emptyForm = {
  name: '',
  section: 'PRIMARY' as ClassGroup['section'],
  order: 0,
  class_teacher: '',
};

export default function ClassesPage() {
  const { user } = useAuth();
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [teachers, setTeachers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClassGroup | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');

  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const canManage = isAdmin || hasModule(user, 'academics');
  const canAccess = isAdmin || isTeacher || hasModule(user, 'academics') || hasModule(user, 'students');

  const load = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    try {
      const data = await api.get<ClassGroup[]>('/classes/');
      setClasses(data);
      setError('');
    } catch (err) {
      setClasses([]);
      setError(err instanceof Error ? err.message : 'Unable to load classes.');
    } finally {
      setLoading(false);
    }
  }, [canAccess]);

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      return;
    }
    load();
    if (isAdmin) {
      api.get<User[]>('/users/?role=TEACHER')
        .then((data) => setTeachers(data))
        .catch(() => setTeachers([]));
    }
  }, [load, isAdmin, canAccess]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return classes.filter((item) => {
      if (sectionFilter && item.section !== sectionFilter) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        (item.class_teacher_name || '').toLowerCase().includes(query)
      );
    });
  }, [classes, search, sectionFilter]);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, order: classes.length + 1 });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(item: ClassGroup) {
    setEditing(item);
    setForm({
      name: item.name,
      section: item.section,
      order: item.order,
      class_teacher: item.class_teacher || '',
    });
    setFormError('');
    setModalOpen(true);
  }

  async function saveClass(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!form.name.trim()) {
      setFormError('Class name is required.');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        section: form.section,
        order: Number(form.order) || 0,
      };
      if (isAdmin) payload.class_teacher = form.class_teacher || null;
      if (editing) {
        await api.patch(`/classes/${editing.id}/`, payload);
        setNotice('Class updated.');
      } else {
        await api.post('/classes/', payload);
        setNotice('Class created.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save class.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteClass(item: ClassGroup) {
    if (deletingId) return;
    if (!window.confirm(`Delete ${item.name}? Students and subject offerings in this class may be affected.`)) return;
    setError('');
    setNotice('');
    setDeletingId(item.id);
    try {
      await api.delete(`/classes/${item.id}/`);
      setNotice('Class deleted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete class.');
    } finally {
      setDeletingId(null);
    }
  }

  if (!canAccess) {
    return (
      <div>
        <PageHeader title="Classes" />
        <Alert tone="warning">Classes are available to school admins, teachers and authorised staff.</Alert>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Classes"
        subtitle="Organise classes by section, assign class teachers and open the class register."
        actions={canManage ? <Button onClick={openCreate}><Icon name="plus" className="h-4 w-4" />New class</Button> : undefined}
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      <div className="mb-5 flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search classes or class teachers…" className="pl-9" />
        </div>
        <Select value={sectionFilter} onChange={(event) => setSectionFilter(event.target.value)} className="sm:w-56">
          <option value="">All sections</option>
          {SECTIONS.map((section) => (
            <option key={section} value={section}>{sectionLabel(section)}</option>
          ))}
        </Select>
      </div>

      {loading ? (
        <LoadingBlock label="Loading classes…" />
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            title={classes.length === 0 ? 'No classes yet' : 'No classes match your filters'}
            description={classes.length === 0 ? 'Create classes like Nursery 1, Primary 4 or JSS 2 to start adding students and subjects.' : 'Try clearing your search or section filter.'}
            action={canManage && classes.length === 0 ? <Button onClick={openCreate}>Create first class</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => (
            <Card key={item.id} className="flex flex-col">
              <div className="flex-1 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link href={`/classes/${item.id}`} className="text-lg font-semibold text-slate-900 hover:text-brand-700">
                      {item.name}
                    </Link>
                    <div className="mt-1.5">
                      <Badge tone={sectionTone[item.section] || 'slate'}>{sectionLabel(item.section)}</Badge>
                    </div>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                    <Icon name="classes" className="h-5 w-5" />
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Students</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">{item.student_count}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Subjects</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">{item.subject_count}</dd>
                  </div>
                </dl>
                <div className="mt-3 rounded-lg border border-slate-100 px-3 py-2 text-sm">
                  <p className="text-xs text-slate-500">Class teacher</p>
                  <p className="mt-0.5 font-medium text-slate-800">
                    {item.class_teacher_name || <span className="font-normal text-slate-400">Not assigned</span>}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3">
                <Link href={`/classes/${item.id}`}>
                  <Button variant="soft" size="sm">Open class</Button>
                </Link>
                {canManage && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => openEdit(item)}><Icon name="edit" className="h-3.5 w-3.5" />Edit</Button>
                    <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" disabled={deletingId === item.id} onClick={() => deleteClass(item)}><Icon name="trash" className="h-3.5 w-3.5" />Delete</Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit class' : 'New class'} onClose={() => setModalOpen(false)}>
        <form onSubmit={saveClass} className="space-y-4">
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Class name" htmlFor="class-name" required className="sm:col-span-2">
              <Input id="class-name" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="e.g. Primary 4A" />
            </Field>
            <Field label="Section" htmlFor="class-section" required>
              <Select id="class-section" value={form.section} onChange={(event) => setForm((prev) => ({ ...prev, section: event.target.value as ClassGroup['section'] }))}>
                {SECTIONS.map((section) => (
                  <option key={section} value={section}>{sectionLabel(section)}</option>
                ))}
              </Select>
            </Field>
            <Field label="Display order" htmlFor="class-order">
              <Input id="class-order" type="number" min={0} value={form.order} onChange={(event) => setForm((prev) => ({ ...prev, order: Number(event.target.value) }))} />
            </Field>
            <Field label="Class teacher" htmlFor="class-teacher" hint={isAdmin ? 'The class teacher leads attendance, results and can register students.' : 'Only school admins can assign or change class teachers.'} className="sm:col-span-2">
              {isAdmin ? (
                <Select id="class-teacher" value={form.class_teacher} onChange={(event) => setForm((prev) => ({ ...prev, class_teacher: event.target.value }))}>
                  <option value="">Unassigned</option>
                  {teachers.map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>{teacher.name} ({teacher.phone})</option>
                  ))}
                </Select>
              ) : (
                <Textarea readOnly rows={1} value={editing?.class_teacher_name || 'No class teacher assigned'} className="bg-slate-50" />
              )}
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save changes' : 'Create class'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
