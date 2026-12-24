'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Icon } from '@/components/icons';
import { StudentFormModal } from '@/components/student-form-modal';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
} from '@/components/ui';
import { api, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { copyText } from '@/lib/format';
import type { ClassGroup, Student } from '@/lib/types';

export default function StudentsPage() {
  const { user } = useAuth();
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [credentials, setCredentials] = useState<{ label: string; regNumber: string; password: string } | null>(null);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);

  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const canAccess = isAdmin || isTeacher || hasModule(user, 'students');
  const canManageStudents = isAdmin || hasModule(user, 'students');
  const teacherClasses = useMemo(() => classes.filter((item) => item.class_teacher === user?.id), [classes, user?.id]);
  const registrableClasses = isTeacher ? teacherClasses : classes;
  const canAdd = canManageStudents || (isTeacher && teacherClasses.length > 0);

  const hasLoaded = useRef(false);
  const loadRequest = useRef(0);

  const load = useCallback(async () => {
    if (!canAccess) return;
    const requestId = ++loadRequest.current;
    if (!hasLoaded.current) setLoading(true);
    try {
      const [studentList, classList] = await Promise.all([
        api.get<Student[]>(`/students/${qs({ search, class_group: classFilter, status: statusFilter })}`),
        api.get<ClassGroup[]>('/classes/'),
      ]);
      if (requestId !== loadRequest.current) return;
      setStudents(studentList);
      setClasses(classList);
      setError('');
      hasLoaded.current = true;
    } catch (err) {
      if (requestId !== loadRequest.current) return;
      if (!hasLoaded.current) setStudents([]);
      setError(err instanceof Error ? err.message : 'Unable to load students.');
    } finally {
      if (requestId === loadRequest.current) setLoading(false);
    }
  }, [search, classFilter, statusFilter, canAccess]);

  useEffect(() => {
    return () => {
      loadRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      return;
    }
    const timer = setTimeout(load, search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      loadRequest.current += 1;
    };
  }, [load, search, canAccess]);

  async function handleSaved(student: Student, initialPassword?: string, created?: boolean) {
    setError('');
    setNotice(created ? 'Student registered.' : 'Student saved.');
    if (initialPassword) {
      setCredentials({ label: `${student.full_name} (${student.reg_number})`, regNumber: student.reg_number, password: initialPassword });
    }
    await load();
  }

  async function resetPassword(student: Student) {
    if (!window.confirm(`Reset password for ${student.full_name}?`)) return;
    try {
      const data = await api.post<{ initial_password: string }>(`/students/${student.id}/reset-password/`);
      setCredentials({ label: `${student.full_name} (${student.reg_number})`, regNumber: student.reg_number, password: data.initial_password });
      setNotice('Password reset successfully.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    }
  }

  async function deleteStudent(student: Student) {
    if (!window.confirm(`Remove ${student.full_name} and their login account? This cannot be undone.`)) return;
    try {
      await api.delete(`/students/${student.id}/`);
      setNotice('Student removed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove student.');
    }
  }

  const canEditStudent = (student: Student) => canManageStudents || (isTeacher && classes.find((c) => c.id === student.class_group)?.class_teacher === user?.id);

  if (!canAccess) {
    return (
      <div>
        <PageHeader title="Students" />
        <Alert tone="warning">Student records are available to school admins, class teachers and authorised staff.</Alert>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Students"
        subtitle="Student register with class placements and required parent/guardian phone numbers."
        actions={canAdd ? <Button onClick={() => { setEditing(null); setModalOpen(true); }}><Icon name="plus" className="h-4 w-4" />Register student</Button> : undefined}
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}
      {credentials && (
        <Alert tone="info" title="Student login credentials" className="mb-5" onClose={() => setCredentials(null)}>
          <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-brand-200 bg-white px-3 py-2 font-mono text-sm text-slate-800">
            <span>{credentials.label}</span>
            <span className="text-slate-500">Reg: {credentials.regNumber}</span>
            <span className="font-semibold">Password: {credentials.password}</span>
            <button type="button" onClick={() => copyText(credentials.password)} className="ml-auto rounded-md px-2 py-1 font-sans text-xs font-medium text-brand-700 hover:bg-brand-50">
              Copy password
            </button>
          </div>
        </Alert>
      )}

      <div className="mb-5 flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name, registration number or parent phone…" className="pl-9" />
        </div>
        <Select value={classFilter} onChange={(event) => setClassFilter(event.target.value)} className="sm:w-52">
          <option value="">All classes</option>
          {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
        <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="sm:w-40">
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </Select>
      </div>

      <Card>
        {loading ? (
          <LoadingBlock label="Loading students…" />
        ) : students.length === 0 ? (
          <EmptyState
            title="No students found"
            description={search || classFilter || statusFilter ? 'Try adjusting your search or filters.' : 'Register your first student to get started.'}
            action={canAdd && !search && !classFilter && !statusFilter ? <Button onClick={() => { setEditing(null); setModalOpen(true); }}>Register student</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Student</th>
                  <th className="px-5 py-3 font-medium">Class</th>
                  <th className="px-5 py-3 font-medium">Parent / guardian phone</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Login</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((student) => (
                  <tr key={student.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900">{student.full_name}</p>
                      <p className="text-xs text-slate-500">{student.reg_number}</p>
                    </td>
                    <td className="px-5 py-3">
                      <Link href={`/classes/${student.class_group}`} className="font-medium text-brand-700 hover:underline">{student.class_name}</Link>
                    </td>
                    <td className="px-5 py-3">
                      <p className="text-slate-700">{student.parent_phone}</p>
                      {student.parent_name && <p className="text-xs text-slate-400">{student.parent_name}</p>}
                    </td>
                    <td className="px-5 py-3"><Badge tone={student.status === 'ACTIVE' ? 'green' : 'slate'}>{student.status === 'ACTIVE' ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="px-5 py-3"><Badge tone={student.has_account ? 'brand' : 'amber'}>{student.has_account ? 'Active' : 'None'}</Badge></td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1">
                        {canEditStudent(student) && (
                          <Button variant="ghost" size="sm" onClick={() => { setEditing(student); setModalOpen(true); }}><Icon name="edit" className="h-3.5 w-3.5" />Edit</Button>
                        )}
                        {canEditStudent(student) && <Button variant="ghost" size="sm" onClick={() => resetPassword(student)}>Reset password</Button>}
                        {canManageStudents && (
                          <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" onClick={() => deleteStudent(student)}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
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

      {students.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">Showing {students.length} student{students.length === 1 ? '' : 's'}.</p>
      )}

      <StudentFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={handleSaved}
        student={editing}
        classes={registrableClasses}
      />
    </div>
  );
}
