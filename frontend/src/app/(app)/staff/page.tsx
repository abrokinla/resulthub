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
import { copyText, roleLabel } from '@/lib/format';
import type { User } from '@/lib/types';

const MODULES = [
  { key: 'students', label: 'Students' },
  { key: 'academics', label: 'Classes & Subjects' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'results', label: 'Results & Scores' },
  { key: 'finance', label: 'Finance' },
  { key: 'questionbank', label: 'Question Bank' },
];

const emptyForm = {
  name: '',
  email: '',
  phone: '',
  role: 'TEACHER' as 'TEACHER' | 'STAFF' | 'ADMIN',
  permissions: [] as string[],
  password: '',
  is_active: true,
};

export default function StaffPage() {
  const { user } = useAuth();
  const [people, setPeople] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [credentials, setCredentials] = useState<{ name: string; phone: string; email: string; password: string } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  const isAdmin = user?.role === 'ADMIN';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<User[]>('/users/');
      setPeople(data.filter((item) => item.role !== 'STUDENT'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) load();
    else setLoading(false);
  }, [isAdmin, load]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return people.filter((person) => {
      if (roleFilter && person.role !== roleFilter) return false;
      if (!query) return true;
      return (
        person.name.toLowerCase().includes(query) ||
        (person.email || '').toLowerCase().includes(query) ||
        person.phone.toLowerCase().includes(query)
      );
    });
  }, [people, search, roleFilter]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(person: User) {
    setEditing(person);
    setForm({
      name: person.name,
      email: person.email || '',
      phone: person.phone,
      role: person.role as 'TEACHER' | 'STAFF' | 'ADMIN',
      permissions: person.permissions || [],
      password: '',
      is_active: person.is_active,
    });
    setFormError('');
    setModalOpen(true);
  }

  function togglePermission(key: string) {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter((item) => item !== key)
        : [...prev.permissions, key],
    }));
  }

  async function savePerson(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!form.name.trim() || !form.phone.trim()) {
      setFormError('Name and mobile number are required.');
      return;
    }
    if (!editing && form.role !== 'STAFF' && form.email.trim() === '') {
      // email optional for all accounts; backend allows blank/null
    }
    if (form.password && form.password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        const payload: Record<string, unknown> = {
          name: form.name.trim(),
          email: form.email.trim() || null,
          phone: form.phone.trim(),
          is_active: form.is_active,
        };
        if (editing.role === 'STAFF') payload.permissions = form.permissions;
        if (form.password) payload.password = form.password;
        await api.patch(`/users/${editing.id}/`, payload);
        setNotice('Account updated.');
      } else {
        const payload: Record<string, unknown> = {
          name: form.name.trim(),
          email: form.email.trim() || null,
          phone: form.phone.trim(),
          role: form.role,
          permissions: form.role === 'STAFF' ? form.permissions : [],
        };
        if (form.password) payload.password = form.password;
        const created = await api.post<User & { initial_password?: string }>('/users/', payload);
        setNotice('Account created.');
        if (created.initial_password) {
          setCredentials({
            name: created.name,
            phone: created.phone,
            email: created.email || '',
            password: created.initial_password,
          });
        }
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save account.');
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(person: User) {
    if (person.id === user?.id) return;
    if (!window.confirm(`Deactivate ${person.name}? They will no longer be able to sign in.`)) return;
    try {
      await api.delete(`/users/${person.id}/`);
      setNotice('Account deactivated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to deactivate account.');
    }
  }

  async function reactivate(person: User) {
    try {
      await api.patch(`/users/${person.id}/`, { is_active: true });
      setNotice('Account reactivated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reactivate account.');
    }
  }

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title="Staff & Teachers" />
        <Alert tone="warning">Only school administrators can manage staff and teacher accounts.</Alert>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Staff & Teachers"
        subtitle="Create teacher and staff accounts. Teachers sign in with their mobile number and password."
        actions={<Button onClick={openCreate}><Icon name="plus" className="h-4 w-4" />Add person</Button>}
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}
      {credentials && (
        <Alert tone="info" title="Account created — share these login details" className="mb-5" onClose={() => setCredentials(null)}>
          <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm text-slate-800">
            <span className="font-semibold">{credentials.name}</span>
            <span>Mobile: {credentials.phone}</span>
            {credentials.email && <span>Email: {credentials.email}</span>}
            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">Password: {credentials.password}</span>
            <button type="button" onClick={() => copyText(credentials.password)} className="ml-auto rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50">
              Copy password
            </button>
          </div>
          <p className="mt-2 text-xs">The password is only shown once. Store it securely before leaving this page.</p>
        </Alert>
      )}

      <div className="mb-5 flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name, email or phone…" className="pl-9" />
        </div>
        <Select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className="sm:w-48">
          <option value="">All roles</option>
          <option value="TEACHER">Teachers</option>
          <option value="STAFF">Staff</option>
          <option value="ADMIN">School Admins</option>
        </Select>
      </div>

      <Card>
        {loading ? (
          <LoadingBlock label="Loading staff…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={people.length === 0 ? 'No teachers or staff yet' : 'No accounts match your filters'}
            description={people.length === 0 ? 'Add teachers and other staff so they can access ResultHub.' : 'Try a different search or role filter.'}
            action={people.length === 0 ? <Button onClick={openCreate}>Add first person</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Name</th>
                  <th className="px-5 py-3 font-medium">Role</th>
                  <th className="px-5 py-3 font-medium">Contact</th>
                  <th className="px-5 py-3 font-medium">Permissions</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((person) => (
                  <tr key={person.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900">{person.name}</p>
                      {person.email && <p className="text-xs text-slate-500">{person.email}</p>}
                    </td>
                    <td className="px-5 py-3"><Badge tone={person.role === 'ADMIN' ? 'brand' : person.role === 'TEACHER' ? 'green' : 'slate'}>{roleLabel(person.role)}</Badge></td>
                    <td className="px-5 py-3 text-slate-700">{person.phone}</td>
                    <td className="px-5 py-3">
                      {person.role === 'ADMIN' ? (
                        <span className="text-xs text-slate-500">Full access</span>
                      ) : person.role === 'STAFF' ? (
                        <div className="flex flex-wrap gap-1">
                          {(person.permissions || []).length === 0 ? (
                            <span className="text-xs text-slate-400">No modules</span>
                          ) : (
                            person.permissions.map((permission) => (
                              <Badge key={permission} tone="slate">{MODULES.find((item) => item.key === permission)?.label || permission}</Badge>
                            ))
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">Assigned via classes & subjects</span>
                      )}
                    </td>
                    <td className="px-5 py-3"><Badge tone={person.is_active ? 'green' : 'rose'}>{person.is_active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openEdit(person)}><Icon name="edit" className="h-3.5 w-3.5" />Edit</Button>
                        {person.id !== user?.id && person.is_active && (
                          <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" onClick={() => deactivate(person)}>Deactivate</Button>
                        )}
                        {person.id !== user?.id && !person.is_active && (
                          <Button variant="ghost" size="sm" onClick={() => reactivate(person)}>Reactivate</Button>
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

      <Modal open={modalOpen} title={editing ? `Edit ${editing.name}` : 'Add teacher or staff'} onClose={() => setModalOpen(false)}>
        <form onSubmit={savePerson} className="space-y-4">
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="person-name" required className="sm:col-span-2">
              <Input id="person-name" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="e.g. Mrs. Funke Adeyemi" />
            </Field>
            <Field label="Mobile number" htmlFor="person-phone" required hint="Used to sign in along with a password.">
              <Input id="person-phone" value={form.phone} onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))} placeholder="0803 000 0000" />
            </Field>
            <Field label="Email address" htmlFor="person-email">
              <Input id="person-email" type="email" value={form.email} onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))} placeholder="Optional" />
            </Field>
            <Field label="Role" htmlFor="person-role" required hint={editing ? 'Role cannot be changed after creation.' : undefined}>
              <Select id="person-role" disabled={!!editing} value={form.role} onChange={(event) => setForm((prev) => ({ ...prev, role: event.target.value as typeof form.role }))}>
                <option value="TEACHER">Teacher</option>
                <option value="STAFF">Staff (module access)</option>
                <option value="ADMIN">School Admin</option>
              </Select>
            </Field>
            <Field label={editing ? 'New password (optional)' : 'Password (optional)'} htmlFor="person-password" hint={editing ? 'Leave blank to keep current password.' : 'Leave blank to generate securely.'}>
              <Input id="person-password" type="text" value={form.password} onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))} placeholder={editing ? 'New password' : 'Auto-generated'} />
            </Field>
          </div>

          {form.role === 'STAFF' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-medium text-slate-800">Module access</p>
              <p className="mt-0.5 text-xs text-slate-500">Choose which parts of ResultHub this staff member can use.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {MODULES.map((module) => (
                  <label key={module.key} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                      checked={form.permissions.includes(module.key)}
                      onChange={() => togglePermission(module.key)}
                    />
                    {module.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {editing && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                checked={form.is_active}
                onChange={(event) => setForm((prev) => ({ ...prev, is_active: event.target.checked }))}
              />
              Account is active
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save changes' : 'Create account'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
