'use client';

import { clsx } from 'clsx';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { Student } from '@/lib/types';

import { Icon } from './icons';

interface SearchableStudentSelectProps {
  id?: string;
  students: Student[];
  value: string;
  onChange: (studentId: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

function wildcardPattern(term: string): RegExp {
  const escaped = term
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`.*${escaped}.*`, 'i');
}

export function matchesStudentSearch(student: Student, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = `${student.full_name} ${student.reg_number} ${student.class_name}`.toLowerCase();
  return terms.every((term) => {
    if (term.includes('*') || term.includes('?')) {
      return wildcardPattern(term).test(haystack);
    }
    return haystack.includes(term);
  });
}

export function SearchableStudentSelect({
  id,
  students,
  value,
  onChange,
  placeholder = 'Select a student',
  disabled = false,
}: SearchableStudentSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const baseId = id || generatedId;
  const listboxId = `${baseId}-listbox`;
  const searchId = `${baseId}-search`;

  const selected = useMemo(
    () => students.find((student) => student.id === value) || null,
    [students, value],
  );
  const filtered = useMemo(
    () => students.filter((student) => matchesStudentSearch(student, query)),
    [students, query],
  );
  const safeActiveIndex =
    filtered.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), filtered.length - 1);
  const activeOptionId =
    safeActiveIndex >= 0 ? `${listboxId}-option-${filtered[safeActiveIndex].id}` : undefined;

  function openDropdown() {
    if (disabled) return;
    const selectedIndex = students.findIndex((student) => student.id === value);
    setQuery('');
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }

  function closeDropdown(restoreFocus = false) {
    setOpen(false);
    setQuery('');
    if (restoreFocus) triggerRef.current?.focus();
  }

  function selectStudent(student: Student) {
    onChange(student.id);
    closeDropdown(true);
  }

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || !activeOptionId) return;
    document.getElementById(activeOptionId)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeOptionId]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDropdown(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length === 0) return;
      setActiveIndex((prev) => {
        const current = Math.min(Math.max(prev, 0), filtered.length - 1);
        return Math.min(filtered.length - 1, current + 1);
      });
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length === 0) return;
      setActiveIndex((prev) => {
        const current = Math.min(Math.max(prev, 0), filtered.length - 1);
        return Math.max(0, current - 1);
      });
      return;
    }
    if (event.key === 'Home' && document.activeElement === searchRef.current) {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === 'End' && document.activeElement === searchRef.current) {
      event.preventDefault();
      setActiveIndex(Math.max(0, filtered.length - 1));
      return;
    }
    if (event.key === 'Enter') {
      // Keep Enter inside the picker from submitting the payment form.
      event.preventDefault();
      event.stopPropagation();
      const student = filtered[safeActiveIndex];
      if (student) selectStudent(student);
    }
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={handleKeyDown}
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
          closeDropdown();
        }
      }}
    >
      <button
        ref={triggerRef}
        id={baseId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? closeDropdown() : openDropdown())}
        onKeyDown={(event) => {
          if (!open && event.key === 'ArrowDown') {
            event.preventDefault();
            openDropdown();
          }
        }}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-50 disabled:text-slate-500"
      >
        <span className={clsx('min-w-0 truncate', !selected && 'text-slate-400')}>
          {selected
            ? `${selected.full_name} — ${selected.class_name} (${selected.reg_number})`
            : placeholder}
        </span>
        <Icon
          name="chevron"
          className={clsx('h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 p-2">
            <div className="relative">
              <Icon
                name="search"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              />
              <input
                ref={searchRef}
                id={searchId}
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Search name, reg no or class…"
                aria-label="Search students"
                aria-autocomplete="list"
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                autoComplete="off"
                className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
            <p className="mt-1.5 px-1 text-[11px] text-slate-400">
              Matches name, registration number or class. Use * and ? as wildcards.
            </p>
          </div>
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Students"
            className="max-h-60 overflow-y-auto py-1"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-slate-500">
                No students match “{query.trim()}”
              </li>
            ) : (
              filtered.map((student, index) => {
                const isActive = index === safeActiveIndex;
                const isSelected = student.id === value;
                return (
                  <li
                    key={student.id}
                    id={`${listboxId}-option-${student.id}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectStudent(student)}
                    className={clsx(
                      'cursor-pointer px-3 py-2 text-sm',
                      isActive ? 'bg-brand-50' : 'hover:bg-slate-50',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-medium text-slate-900">
                        {student.full_name}
                      </span>
                      {isSelected && <Icon name="check" className="h-4 w-4 shrink-0 text-brand-600" />}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {student.class_name} · {student.reg_number}
                    </p>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
