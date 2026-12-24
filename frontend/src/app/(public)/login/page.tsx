'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Alert, Button, Field, Input } from '@/components/ui';
import { Icon } from '@/components/icons';
import { useAuth } from '@/lib/auth';

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    if (!loading && user) router.replace('/dashboard');
  }, [loading, user, router]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('Enter your login details to continue.');
      return;
    }
    setSubmitting(true);
    try {
      await login(identifier.trim(), password);
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f6fb] lg:grid lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-800 via-brand-700 to-slate-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-brand-400/20 blur-2xl" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-sm font-bold ring-1 ring-white/25">
            RH
          </div>
          <span className="text-lg font-semibold">ResultHub</span>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            One calm place for your school&apos;s results and daily operations.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-brand-100">
            Manage classes, students, attendance, scores, curriculum, question banks and fees — with
            clear, reliable records for every term.
          </p>
          <div className="mt-8 grid gap-3 text-sm text-brand-50">
            {[
              'Attendance reminders for class teachers',
              'Automated results with mid-term highlighting',
              'CBT question bank with editable Word exports',
              'Student fee ledger and finance dashboard',
            ].map((item) => (
              <div key={item} className="flex items-center gap-2.5">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-200">
                  <Icon name="check" className="h-3.5 w-3.5" />
                </span>
                {item}
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-brand-200">Secure, school-scoped access for every role.</p>
      </div>

      <div className="flex min-h-screen items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white">
              RH
            </div>
            <span className="text-lg font-semibold text-slate-900">ResultHub</span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome back</h2>
          <p className="mt-1 text-sm text-slate-500">Sign in to your school account.</p>

          <form method="post" onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && <Alert tone="danger">{error}</Alert>}
            <Field label="Email, mobile number, or registration number" htmlFor="identifier" required>
              <Input
                id="identifier"
                name="identifier"
                autoComplete="username"
                placeholder="you@school.com or 0803 000 0000"
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
              />
            </Field>
            <Field label="Password" htmlFor="password" required>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            <Button type="submit" className="w-full" size="lg" loading={submitting} disabled={!ready}>
              Sign in
            </Button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-500">
            Teachers can sign in with their mobile number and password. Students use their
            registration number.
          </p>

          <div className="mt-8 border-t border-slate-200 pt-6 text-center text-sm text-slate-600">
            New to ResultHub?{' '}
            <Link href="/register" className="font-semibold text-brand-600 hover:text-brand-700">
              Register your school
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
