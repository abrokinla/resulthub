'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Icon } from '@/components/icons';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { isAdmin, useAuth } from '@/lib/auth';
import { permissionLabel, roleLabel } from '@/lib/format';

export default function AccountPage() {
  const { user, logout, refreshMe } = useAuth();
  const router = useRouter();
  const admin = isAdmin(user);

  const [schoolForm, setSchoolForm] = useState({ name: '', email: '', phone: '', address: '' });
  const [schoolError, setSchoolError] = useState('');
  const [schoolSaving, setSchoolSaving] = useState(false);
  const [schoolNotice, setSchoolNotice] = useState('');

  const [passwordForm, setPasswordForm] = useState({ current_password: '', new_password: '', confirm: '' });
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  useEffect(() => {
    if (!user?.school) return;
    setSchoolForm({
      name: user.school.name || '',
      email: user.school.email || '',
      phone: user.school.phone || '',
      address: user.school.address || '',
    });
  }, [user]);

  if (!user) return null;

  async function saveSchool(event: React.FormEvent) {
    event.preventDefault();
    setSchoolError('');
    setSchoolNotice('');
    if (!schoolForm.name.trim() || !schoolForm.email.trim()) {
      setSchoolError('School name and email are required.');
      return;
    }
    setSchoolSaving(true);
    try {
      await api.patch('/school/', {
        name: schoolForm.name.trim(),
        email: schoolForm.email.trim(),
        phone: schoolForm.phone.trim(),
        address: schoolForm.address.trim(),
      });
      await refreshMe();
      setSchoolNotice('School details updated.');
    } catch (err) {
      setSchoolError(err instanceof Error ? err.message : 'Unable to update school details.');
    } finally {
      setSchoolSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError('');
    setPasswordNotice('');
    if (!passwordForm.current_password || !passwordForm.new_password) {
      setPasswordError('Enter your current and new password.');
      return;
    }
    if (passwordForm.new_password.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (passwordForm.new_password !== passwordForm.confirm) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setPasswordSaving(true);
    try {
      await api.post('/auth/change-password/', {
        current_password: passwordForm.current_password,
        new_password: passwordForm.new_password,
      });
      setPasswordForm({ current_password: '', new_password: '', confirm: '' });
      setPasswordNotice('Password changed successfully.');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setPasswordSaving(false);
    }
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Account</h1>
        <p className="mt-1 text-sm text-slate-500">Your profile, school details and security settings.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Your profile" subtitle="Account details used to sign in." />
          <dl className="divide-y divide-slate-100 px-5 text-sm">
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-slate-500">Full name</dt>
              <dd className="font-medium text-slate-900">{user.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-slate-500">Role</dt>
              <dd><Badge tone={user.role === 'ADMIN' ? 'brand' : user.role === 'TEACHER' ? 'green' : 'slate'}>{roleLabel(user.role)}</Badge></dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-slate-500">Email</dt>
              <dd className="font-medium text-slate-900">{user.email || '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="text-slate-500">Mobile number</dt>
              <dd className="font-medium text-slate-900">{user.phone}</dd>
            </div>
            {user.role === 'STUDENT' && user.student && (
              <>
                <div className="flex items-center justify-between gap-3 py-3">
                  <dt className="text-slate-500">Registration number</dt>
                  <dd className="font-medium text-slate-900">{user.student.reg_number}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <dt className="text-slate-500">Class</dt>
                  <dd className="font-medium text-slate-900">{user.student.class_name}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <dt className="text-slate-500">Parent / guardian phone</dt>
                  <dd className="font-medium text-slate-900">{user.student.parent_phone}</dd>
                </div>
              </>
            )}
            {user.role === 'STAFF' && (
              <div className="py-3">
                <dt className="mb-2 text-slate-500">Module access</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {(user.permissions || []).length === 0 ? (
                    <span className="text-xs text-slate-400">No modules assigned</span>
                  ) : (
                    user.permissions.map((permission) => <Badge key={permission} tone="slate">{permissionLabel(permission)}</Badge>)
                  )}
                </dd>
              </div>
            )}
          </dl>
          <div className="border-t border-slate-100 px-5 py-4">
            <Button
              variant="secondary"
              onClick={() => {
                logout();
                router.replace('/login');
              }}
            >
              <Icon name="logout" className="h-4 w-4" />
              Sign out
            </Button>
          </div>
        </Card>

        <Card>
          <CardHeader title="Change password" subtitle="Use at least 6 characters." />
          <form onSubmit={changePassword} className="space-y-4 p-5">
            {passwordError && <Alert tone="danger">{passwordError}</Alert>}
            {passwordNotice && <Alert tone="success">{passwordNotice}</Alert>}
            <Field label="Current password" htmlFor="current-password" required>
              <Input id="current-password" type="password" autoComplete="current-password" value={passwordForm.current_password} onChange={(event) => setPasswordForm((prev) => ({ ...prev, current_password: event.target.value }))} />
            </Field>
            <Field label="New password" htmlFor="new-password" required>
              <Input id="new-password" type="password" autoComplete="new-password" value={passwordForm.new_password} onChange={(event) => setPasswordForm((prev) => ({ ...prev, new_password: event.target.value }))} />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm-password" required>
              <Input id="confirm-password" type="password" autoComplete="new-password" value={passwordForm.confirm} onChange={(event) => setPasswordForm((prev) => ({ ...prev, confirm: event.target.value }))} />
            </Field>
            <Button type="submit" loading={passwordSaving}>Update password</Button>
          </form>
        </Card>

        {admin && (
          <Card className="lg:col-span-2">
            <CardHeader title="School details" subtitle="Shown on results and exported documents." />
            <form onSubmit={saveSchool} className="space-y-4 p-5">
              {schoolError && <Alert tone="danger">{schoolError}</Alert>}
              {schoolNotice && <Alert tone="success">{schoolNotice}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="School name" htmlFor="school-name" required>
                  <Input id="school-name" value={schoolForm.name} onChange={(event) => setSchoolForm((prev) => ({ ...prev, name: event.target.value }))} />
                </Field>
                <Field label="School email" htmlFor="school-email" required>
                  <Input id="school-email" type="email" value={schoolForm.email} onChange={(event) => setSchoolForm((prev) => ({ ...prev, email: event.target.value }))} />
                </Field>
                <Field label="School phone" htmlFor="school-phone">
                  <Input id="school-phone" value={schoolForm.phone} onChange={(event) => setSchoolForm((prev) => ({ ...prev, phone: event.target.value }))} />
                </Field>
                <Field label="School address" htmlFor="school-address" className="sm:col-span-2">
                  <Textarea id="school-address" rows={2} value={schoolForm.address} onChange={(event) => setSchoolForm((prev) => ({ ...prev, address: event.target.value }))} />
                </Field>
              </div>
              <Button type="submit" loading={schoolSaving}>Save school details</Button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
