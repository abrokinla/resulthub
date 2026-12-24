'use client';

import { clsx } from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { hasModule, useAuth } from '@/lib/auth';
import { roleLabel } from '@/lib/format';
import type { User } from '@/lib/types';
import { Icon } from './icons';
import { Spinner } from './ui';

const NAV_ITEMS: {
  href: string;
  label: string;
  icon: 'dashboard' | 'classes' | 'students' | 'subjects' | 'staff' | 'terms' | 'attendance' | 'scores' | 'results' | 'curriculum' | 'questions' | 'finance' | 'account';
  show: (user: User) => boolean;
}[] = [
  { href: '/dashboard', label: 'Dashboard', icon: 'dashboard', show: () => true },
  {
    href: '/classes',
    label: 'Classes',
    icon: 'classes',
    show: (user) => user.role === 'ADMIN' || user.role === 'TEACHER' || hasModule(user, 'academics') || hasModule(user, 'students'),
  },
  {
    href: '/students',
    label: 'Students',
    icon: 'students',
    show: (user) => user.role === 'ADMIN' || user.role === 'TEACHER' || hasModule(user, 'students'),
  },
  {
    href: '/subjects',
    label: 'Subjects',
    icon: 'subjects',
    show: (user) => user.role === 'ADMIN' || hasModule(user, 'academics'),
  },
  { href: '/staff', label: 'Staff & Teachers', icon: 'staff', show: (user) => user.role === 'ADMIN' },
  { href: '/terms', label: 'Terms', icon: 'terms', show: (user) => user.role === 'ADMIN' },
  {
    href: '/attendance',
    label: 'Attendance',
    icon: 'attendance',
    show: (user) => user.role === 'ADMIN' || user.role === 'TEACHER' || hasModule(user, 'attendance'),
  },
  {
    href: '/scores',
    label: 'Score Entry',
    icon: 'scores',
    show: (user) => user.role === 'ADMIN' || user.role === 'TEACHER' || hasModule(user, 'results'),
  },
  {
    href: '/results',
    label: 'Results',
    icon: 'results',
    show: (user) => user.role === 'STUDENT' || user.role === 'ADMIN' || user.role === 'TEACHER' || hasModule(user, 'results'),
  },
  {
    href: '/curriculum',
    label: 'Curriculum',
    icon: 'curriculum',
    show: (user) => user.role === 'ADMIN' || user.role === 'TEACHER' || hasModule(user, 'academics') || hasModule(user, 'questionbank'),
  },
  {
    href: '/questions',
    label: 'Question Bank',
    icon: 'questions',
    show: (user) => user.role === 'ADMIN' || user.role === 'TEACHER' || hasModule(user, 'questionbank'),
  },
  {
    href: '/finance',
    label: 'Finance',
    icon: 'finance',
    show: (user) => user.role === 'ADMIN' || hasModule(user, 'finance'),
  },
  { href: '/account', label: 'Account', icon: 'account', show: () => true },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  const items = NAV_ITEMS.filter((item) => item.show(user));

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white shadow-sm">
          RH
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">ResultHub</p>
          <p className="truncate text-xs text-slate-500">{user.school?.name || 'School Portal'}</p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                active ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
              )}
            >
              <Icon name={item.icon} className="h-4.5 w-4.5 h-[18px] w-[18px]" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-slate-200 p-3">
        <div className="mb-2 rounded-lg bg-slate-50 px-3 py-2">
          <p className="truncate text-sm font-medium text-slate-800">{user.name}</p>
          <p className="text-xs text-slate-500">{roleLabel(user.role)}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            logout();
            router.replace('/login');
          }}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700"
        >
          <Icon name="logout" className="h-[18px] w-[18px]" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f4f6fb]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block print:hidden">
        {sidebar}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <button
            type="button"
            autoFocus
            aria-label="Close navigation"
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">{sidebar}</aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden print:hidden">
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
          >
            <Icon name="menu" className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-[10px] font-bold text-white">RH</span>
            <span className="text-sm font-semibold text-slate-900">ResultHub</span>
          </div>
          <div className="w-9" />
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
