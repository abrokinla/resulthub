'use client';

import { useEffect, useState } from 'react';

import { Alert, Button, Field, Input, Modal, PasswordInput, Select } from '@/components/ui';
import { api } from '@/lib/api';
import type { ClassGroup, Student } from '@/lib/types';

export function StudentFormModal({
  open,
  onClose,
  onSaved,
  student,
  classes,
  fixedClassGroup,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (student: Student, initialPassword?: string, created?: boolean) => void;
  student?: Student | null;
  classes: ClassGroup[];
  fixedClassGroup?: string;
}) {
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    parent_phone: '',
    parent_name: '',
    class_group: fixedClassGroup || classes[0]?.id || '',
    status: 'ACTIVE',
    password: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const defaultClassId = fixedClassGroup || classes[0]?.id || '';

  useEffect(() => {
    if (!open) return;
    setError('');
    if (student) {
      setForm({
        first_name: student.first_name,
        last_name: student.last_name,
        parent_phone: student.parent_phone,
        parent_name: student.parent_name || '',
        class_group: student.class_group,
        status: student.status,
        password: '',
      });
    } else {
      setForm({
        first_name: '',
        last_name: '',
        parent_phone: '',
        parent_name: '',
        class_group: defaultClassId,
        status: 'ACTIVE',
        password: '',
      });
    }
  }, [open, student, defaultClassId]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!form.first_name.trim() || !form.last_name.trim()) {
      setError('First name and last name are required.');
      return;
    }
    if (!form.parent_phone.trim()) {
      setError('Parent or guardian phone number is required.');
      return;
    }
    const phone = form.parent_phone.replace(/[\s()-]/g, '');
    if (!/^\+?\d{10,15}$/.test(phone)) {
      setError('Enter a valid parent or guardian phone number (digits only, e.g. 08031234567).');
      return;
    }
    if (!form.class_group) {
      setError('Select a class for this student.');
      return;
    }
    if (form.password && form.password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        parent_phone: form.parent_phone.trim(),
        parent_name: form.parent_name.trim(),
        status: form.status,
      };
      payload.class_group = form.class_group;
      if (!student || form.password) payload.password = form.password || undefined;
      if (student) {
        const data = await api.patch<Student>(`/students/${student.id}/`, payload);
        onSaved(data, data.initial_password, false);
      } else {
        const data = await api.post<Student>('/students/', payload);
        onSaved(data, data.initial_password, true);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save student.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title={student ? 'Edit student' : 'Register student'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor="student-first-name" required>
            <Input id="student-first-name" value={form.first_name} onChange={(event) => setForm((prev) => ({ ...prev, first_name: event.target.value }))} placeholder="e.g. Chidi" />
          </Field>
          <Field label="Last name" htmlFor="student-last-name" required>
            <Input id="student-last-name" value={form.last_name} onChange={(event) => setForm((prev) => ({ ...prev, last_name: event.target.value }))} placeholder="e.g. Okafor" />
          </Field>
          <Field label="Parent / guardian phone number" htmlFor="student-parent-phone" required hint="Required for every student. Used as the primary parent contact." className="sm:col-span-2">
            <Input id="student-parent-phone" value={form.parent_phone} onChange={(event) => setForm((prev) => ({ ...prev, parent_phone: event.target.value }))} placeholder="0803 000 0000" />
          </Field>
          <Field label="Parent / guardian name" htmlFor="student-parent-name">
            <Input id="student-parent-name" value={form.parent_name} onChange={(event) => setForm((prev) => ({ ...prev, parent_name: event.target.value }))} placeholder="Optional" />
          </Field>
          <Field label="Class" htmlFor="student-class" required>
            {fixedClassGroup && !student ? (
              <Input id="student-class" disabled value={classes.find((item) => item.id === fixedClassGroup)?.name || 'Current class'} />
            ) : (
              <Select id="student-class" value={form.class_group} onChange={(event) => setForm((prev) => ({ ...prev, class_group: event.target.value }))}>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Status" htmlFor="student-status">
            <Select id="student-status" value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value }))}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </Select>
          </Field>
          <Field
            label={student ? 'Reset password (optional)' : 'Student password (optional)'}
            htmlFor="student-password"
            hint={student ? 'Leave blank to keep the current password.' : 'Leave blank to generate a password automatically.'}
          >
            <PasswordInput id="student-password" autoComplete="new-password" value={form.password} onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))} placeholder={student ? 'New password' : 'Auto-generated'} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>{student ? 'Save changes' : 'Register student'}</Button>
        </div>
      </form>
    </Modal>
  );
}
