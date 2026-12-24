'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { Icon } from '@/components/icons';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, PasswordInput, Select } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { computeTermMeta, defaultAcademicYear, formatDate, termLabel } from '@/lib/format';

export default function RegisterPage() {
  const { user, loading, registerSchool } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({
    school_name: '',
    school_address: '',
    admin_name: '',
    email: '',
    phone: '',
    password: '',
    confirm_password: '',
    term_name: 'FIRST',
    term_academic_year: defaultAcademicYear(),
    term_start_date: '',
    term_end_date: '',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    if (!loading && user) router.replace('/dashboard');
  }, [loading, user, router]);

  const meta = useMemo(
    () => computeTermMeta(form.term_start_date, form.term_end_date),
    [form.term_start_date, form.term_end_date],
  );

  function update(field: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!form.school_name.trim() || !form.admin_name.trim() || !form.email.trim() || !form.phone.trim() || !form.password) {
      setError('Complete the school and administrator details.');
      return;
    }
    const phone = form.phone.replace(/[\s()-]/g, '');
    if (!/^\+?\d{10,15}$/.test(phone)) {
      setError('Enter a valid mobile number (digits only, e.g. 08030000001).');
      return;
    }
    if (form.password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match.');
      return;
    }
    if (!form.term_academic_year.trim() || !form.term_start_date || !form.term_end_date) {
      setError('Provide the current term details.');
      return;
    }
    if (form.term_start_date >= form.term_end_date) {
      setError('Term end date must be after the start date.');
      return;
    }
    setSubmitting(true);
    try {
      await registerSchool({
        school_name: form.school_name.trim(),
        school_address: form.school_address.trim(),
        admin_name: form.admin_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        term_name: form.term_name as 'FIRST' | 'SECOND' | 'THIRD',
        term_academic_year: form.term_academic_year.trim(),
        term_start_date: form.term_start_date,
        term_end_date: form.term_end_date,
      });
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register school.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f6fb] px-4 py-8 sm:px-6 lg:py-12">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white">
              RH
            </div>
            <div>
              <p className="text-lg font-semibold text-slate-900">ResultHub</p>
              <p className="text-xs text-slate-500">School onboarding</p>
            </div>
          </div>
          <Link href="/login" className="text-sm font-medium text-brand-600 hover:text-brand-700">
            Already have an account? Sign in
          </Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
          <Card>
            <CardHeader
              title="Register your school"
              subtitle="Set up your administrator account and current term to get started."
            />
            <form method="post" onSubmit={handleSubmit} className="space-y-6 p-5">
              {error && <Alert tone="danger">{error}</Alert>}

              <div>
                <h3 className="mb-3 text-sm font-semibold text-slate-900">School details</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="School name" htmlFor="school_name" required className="sm:col-span-2">
                    <Input
                      id="school_name"
                      value={form.school_name}
                      onChange={(event) => update('school_name', event.target.value)}
                      placeholder="e.g. Bright Future Academy"
                    />
                  </Field>
                  <Field label="School address" htmlFor="school_address" className="sm:col-span-2">
                    <Input
                      id="school_address"
                      value={form.school_address}
                      onChange={(event) => update('school_address', event.target.value)}
                      placeholder="Street, city, state"
                    />
                  </Field>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Administrator account</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Full name" htmlFor="admin_name" required>
                    <Input
                      id="admin_name"
                      value={form.admin_name}
                      onChange={(event) => update('admin_name', event.target.value)}
                      placeholder="e.g. Ada Obi"
                    />
                  </Field>
                  <Field label="Email address" htmlFor="email" required>
                    <Input
                      id="email"
                      type="email"
                      value={form.email}
                      onChange={(event) => update('email', event.target.value)}
                      placeholder="admin@school.com"
                    />
                  </Field>
                  <Field label="Mobile number" htmlFor="phone" required hint="You can sign in with this number.">
                    <Input
                      id="phone"
                      value={form.phone}
                      onChange={(event) => update('phone', event.target.value)}
                      placeholder="0803 000 0000"
                    />
                  </Field>
                  <Field label="Password" htmlFor="password" required hint="At least 6 characters.">
                    <PasswordInput
                      id="password"
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(event) => update('password', event.target.value)}
                      placeholder="Create a password"
                    />
                  </Field>
                  <Field label="Confirm password" htmlFor="confirm_password" required className="sm:col-span-2">
                    <PasswordInput
                      id="confirm_password"
                      autoComplete="new-password"
                      value={form.confirm_password}
                      onChange={(event) => update('confirm_password', event.target.value)}
                      placeholder="Re-enter your password"
                    />
                  </Field>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Current term</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Term" htmlFor="term_name" required>
                    <Select
                      id="term_name"
                      value={form.term_name}
                      onChange={(event) => update('term_name', event.target.value)}
                    >
                      <option value="FIRST">First Term</option>
                      <option value="SECOND">Second Term</option>
                      <option value="THIRD">Third Term</option>
                    </Select>
                  </Field>
                  <Field label="Academic year" htmlFor="term_academic_year" required>
                    <Input
                      id="term_academic_year"
                      value={form.term_academic_year}
                      onChange={(event) => update('term_academic_year', event.target.value)}
                      placeholder={defaultAcademicYear()}
                    />
                  </Field>
                  <Field label="Start date" htmlFor="term_start_date" required>
                    <Input
                      id="term_start_date"
                      type="date"
                      value={form.term_start_date}
                      onChange={(event) => update('term_start_date', event.target.value)}
                    />
                  </Field>
                  <Field label="End date" htmlFor="term_end_date" required>
                    <Input
                      id="term_end_date"
                      type="date"
                      value={form.term_end_date}
                      onChange={(event) => update('term_end_date', event.target.value)}
                    />
                  </Field>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  You can edit the term dates or add more terms later. The mid-term date is recalculated
                  automatically whenever the term dates change.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                <p className="text-xs text-slate-500">All data is private to your school.</p>
                <Button type="submit" loading={submitting} size="lg" disabled={!ready}>
                  Create school account
                </Button>
              </div>
            </form>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader title="Term preview" subtitle="Mid-term is calculated automatically from the dates." />
              <div className="p-5">
                {!meta ? (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500">
                    Choose a start and end date to preview the term calendar.
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Total weeks</p>
                        <p className="text-xl font-semibold text-slate-900">{meta.totalWeeks}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Term begins</p>
                        <p className="text-sm font-semibold text-slate-900">{formatDate(form.term_start_date)}</p>
                      </div>
                    </div>

                    <div
                      className="rounded-lg border border-rose-300 bg-rose-50 p-3"
                      aria-label={`Mid-term week ${meta.midTermWeek}, automatically calculated`}
                    >
                      <div className="flex items-center gap-2 text-rose-800">
                        <Icon name="warning" className="h-4 w-4 shrink-0" />
                        <span className="text-xs font-semibold uppercase tracking-wide">Mid-term · auto-calculated</span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-rose-900">
                        Week {meta.midTermWeek} · {formatDate(meta.midTermDate)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Shown in crimson across term calendars and the curriculum planner.
                      </p>
                    </div>

                    <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
                      {meta.weeks.map((week) => (
                        <div
                          key={week.number}
                          className={
                            week.isMidterm
                              ? 'flex items-center justify-between rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800'
                              : 'flex items-center justify-between rounded-md px-3 py-2 text-xs text-slate-500'
                          }
                        >
                          <span className="flex items-center gap-1.5 font-medium">
                            {week.isMidterm && <Icon name="warning" className="h-3.5 w-3.5" />}
                            Week {week.number}
                            {week.isMidterm && <Badge tone="midterm">Mid-term</Badge>}
                          </span>
                          <span>{formatDate(week.startDate)} – {formatDate(week.endDate)}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-slate-500">
                      {termLabel(form.term_name)} · {form.term_academic_year || 'Academic year'}
                    </p>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
