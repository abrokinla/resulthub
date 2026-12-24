'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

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
  PageHeader,
  Select,
} from '@/components/ui';
import { api, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { formatDate, latestWeekdayInput, todayInput } from '@/lib/format';
import type { ClassGroup, Student } from '@/lib/types';

type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE';

interface AttendanceResponse {
  class_group: string;
  class_name: string;
  date: string;
  is_weekday: boolean;
  marked: boolean;
  records: { student_id: string; status: AttendanceStatus }[];
}

function AttendanceContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialClass = searchParams.get('class') || '';
  const initialDate = searchParams.get('date') || latestWeekdayInput();

  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [selectedClass, setSelectedClass] = useState(initialClass);
  const [date, setDate] = useState(initialDate);
  const [students, setStudents] = useState<Student[]>([]);
  const [statuses, setStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [existing, setExisting] = useState<AttendanceResponse | null>(null);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const rosterRequest = useRef(0);

  const isAdmin = user?.role === 'ADMIN';
  const canAttendance = isAdmin || (user?.role === 'STAFF' && hasModule(user, 'attendance')) || user?.role === 'TEACHER';

  useEffect(() => {
    if (!user || !canAttendance) return;
    api.get<ClassGroup[]>('/classes/')
      .then((data) => {
        const allowed = user.role === 'TEACHER' ? data.filter((item) => item.class_teacher === user.id) : data;
        setClasses(allowed);
        setSelectedClass((prev) => {
          if (prev && allowed.some((item) => item.id === prev)) return prev;
          return allowed[0]?.id || '';
        });
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load classes.'))
      .finally(() => setLoadingClasses(false));
  }, [user, canAttendance]);

  const appliedQuery = useRef({ classId: '', date: '' });
  useEffect(() => {
    if (!initialClass || classes.length === 0 || appliedQuery.current.classId === initialClass) return;
    appliedQuery.current.classId = initialClass;
    if (classes.some((item) => item.id === initialClass)) setSelectedClass(initialClass);
  }, [initialClass, classes]);

  useEffect(() => {
    if (!initialDate || appliedQuery.current.date === initialDate) return;
    appliedQuery.current.date = initialDate;
    setDate(initialDate);
  }, [initialDate]);

  const isWeekend = useMemo(() => {
    if (!date) return false;
    const day = new Date(`${date}T00:00:00`).getDay();
    return day === 0 || day === 6;
  }, [date]);
  const isFuture = !!date && date > todayInput();

  useEffect(() => {
    setNotice('');
  }, [selectedClass, date]);

  const loadRoster = useCallback(async () => {
    if (!selectedClass || !date) return;
    const requestId = ++rosterRequest.current;
    setLoadingRoster(true);
    setError('');
    setExisting(null);
    try {
      const [studentList, attendance] = await Promise.all([
        api.get<Student[]>(`/students/${qs({ class_group: selectedClass, status: 'ACTIVE' })}`),
        api.get<AttendanceResponse>(`/attendance/${qs({ class_group: selectedClass, date })}`),
      ]);
      if (requestId !== rosterRequest.current) return;
      setStudents(studentList);
      setExisting(attendance);
      const existingMap = new Map(attendance.records.map((record) => [record.student_id, record.status]));
      const next: Record<string, AttendanceStatus> = {};
      for (const student of studentList) {
        next[student.id] = existingMap.get(student.id) || 'PRESENT';
      }
      setStatuses(next);
    } catch (err) {
      if (requestId !== rosterRequest.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load attendance.');
      setStudents([]);
      setStatuses({});
    } finally {
      if (requestId === rosterRequest.current) setLoadingRoster(false);
    }
  }, [selectedClass, date]);

  useEffect(() => {
    if (canAttendance && selectedClass && date) loadRoster();
  }, [canAttendance, selectedClass, date, loadRoster]);

  function setAll(status: AttendanceStatus) {
    setStatuses((prev) => {
      const next: Record<string, AttendanceStatus> = {};
      for (const student of students) next[student.id] = status;
      return { ...prev, ...next };
    });
  }

  async function saveAttendance() {
    if (!selectedClass || !date) return;
    setError('');
    setNotice('');
    if (isWeekend) {
      setError('Attendance can only be marked on weekdays (Monday to Friday). Choose a weekday.');
      return;
    }
    if (isFuture) {
      setError('Attendance cannot be marked for a future date.');
      return;
    }
    if (students.length === 0) {
      setError('No active students to mark in this class.');
      return;
    }
    setSaving(true);
    try {
      const records = students.map((student) => ({
        student_id: student.id,
        status: statuses[student.id] || 'PRESENT',
      }));
      await api.post('/attendance/mark/', { class_group: selectedClass, date, records });
      setNotice(`Attendance saved for ${classes.find((item) => item.id === selectedClass)?.name || 'class'} on ${formatDate(date)}.`);
      await loadRoster();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save attendance.');
    } finally {
      setSaving(false);
    }
  }

  if (!canAttendance) {
    return (
      <div>
        <PageHeader title="Attendance" />
        <Alert tone="warning">Attendance is managed by class teachers and authorised staff.</Alert>
      </div>
    );
  }

  const selectedClassObj = classes.find((item) => item.id === selectedClass);
  const counts = {
    present: Object.values(statuses).filter((value) => value === 'PRESENT').length,
    absent: Object.values(statuses).filter((value) => value === 'ABSENT').length,
    late: Object.values(statuses).filter((value) => value === 'LATE').length,
  };

  return (
    <div>
      <PageHeader
        title="Attendance"
        subtitle="Class teachers mark attendance Monday to Friday. Unmarked classes appear as reminders on the dashboard."
        actions={
          loadingRoster ? undefined : existing?.marked ? (
            <Badge tone="green"><Icon name="check" className="h-3.5 w-3.5" />Marked for this date</Badge>
          ) : (
            <Badge tone="amber"><Icon name="warning" className="h-3.5 w-3.5" />Not marked yet</Badge>
          )
        }
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {error && <Alert tone="danger" className="mb-5" onClose={() => setError('')}>{error}</Alert>}

      {loadingClasses ? (
        <LoadingBlock label="Loading classes…" />
      ) : classes.length === 0 ? (
        <Card>
          <EmptyState
            title={user?.role === 'TEACHER' ? 'No class assigned to you' : 'No classes yet'}
            description={user?.role === 'TEACHER' ? 'Only a class teacher can mark attendance for a class. Ask your school admin to assign you as class teacher.' : 'Create classes and assign class teachers first.'}
          />
        </Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <div className="grid gap-4 p-5 sm:grid-cols-3">
              <Field label="Class" htmlFor="attendance-class">
                <Select id="attendance-class" value={selectedClass} onChange={(event) => setSelectedClass(event.target.value)}>
                  {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
              <Field label="Date" htmlFor="attendance-date" hint="Weekdays only (Mon–Fri).">
                <Input id="attendance-date" type="date" value={date} max={todayInput()} onChange={(event) => setDate(event.target.value)} />
              </Field>
              <div className="flex items-end">
                <div className="w-full rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <p className="text-xs text-slate-500">Roster</p>
                  <p className="font-semibold text-slate-800">
                    {loadingRoster ? 'Loading…' : `${students.length} active student${students.length === 1 ? '' : 's'}`}
                  </p>
                </div>
              </div>
            </div>
          </Card>

          {isWeekend && (
            <Alert tone="warning" title="Weekend selected">
              Attendance can only be marked from Monday to Friday. Please choose a weekday.
            </Alert>
          )}
          {isFuture && (
            <Alert tone="warning" title="Future date selected">
              Attendance cannot be marked for a future date. Choose today or an earlier weekday.
            </Alert>
          )}

          <Card>
            <CardHeader
              title={`${selectedClassObj?.name || 'Class'} · ${formatDate(date)}`}
              subtitle={
                loadingRoster
                  ? 'Loading roster…'
                  : students.length > 0
                    ? `${counts.present} present · ${counts.absent} absent · ${counts.late} late`
                    : 'No active students in this class.'
              }
              action={
                !loadingRoster && students.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="secondary" size="sm" onClick={() => setAll('PRESENT')}>All present</Button>
                    <Button variant="secondary" size="sm" onClick={() => setAll('ABSENT')}>All absent</Button>
                  </div>
                ) : undefined
              }
            />
            {loadingRoster ? (
              <LoadingBlock label="Loading attendance roster…" />
            ) : students.length === 0 ? (
              <EmptyState title="No active students" description="Register students in this class before marking attendance." />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Student</th>
                        <th className="px-5 py-3 font-medium">Registration number</th>
                        <th className="px-5 py-3 text-right font-medium">Attendance status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {students.map((student) => {
                        const status = statuses[student.id] || 'PRESENT';
                        return (
                          <tr key={student.id} className="hover:bg-slate-50/60">
                            <td className="px-5 py-3 font-medium text-slate-900">{student.full_name}</td>
                            <td className="px-5 py-3 text-slate-600">{student.reg_number}</td>
                            <td className="px-5 py-3">
                              <div className="flex justify-end gap-1" role="group" aria-label={`Attendance for ${student.full_name}`}>
                                {([
                                  { value: 'PRESENT', label: 'Present', active: 'bg-emerald-600 text-white border-emerald-600' },
                                  { value: 'LATE', label: 'Late', active: 'bg-amber-500 text-white border-amber-500' },
                                  { value: 'ABSENT', label: 'Absent', active: 'bg-rose-600 text-white border-rose-600' },
                                ] as const).map((option) => (
                                  <button
                                    key={option.value}
                                    type="button"
                                    aria-pressed={status === option.value}
                                    onClick={() => setStatuses((prev) => ({ ...prev, [student.id]: option.value }))}
                                    className={
                                      status === option.value
                                        ? `rounded-lg border px-3 py-1.5 text-xs font-semibold ${option.active}`
                                        : 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50'
                                    }
                                  >
                                    {option.label}
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4">
                  <p className="text-xs text-slate-500">
                    {existing?.marked ? 'Existing records loaded. Saving will update this date.' : 'New attendance sheet. Present is selected by default.'}
                  </p>
                  <Button onClick={saveAttendance} loading={saving} disabled={isWeekend || isFuture || loadingRoster || students.length === 0}>
                    <Icon name="check" className="h-4 w-4" />
                    Save attendance
                  </Button>
                </div>
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

export default function AttendancePage() {
  return (
    <Suspense fallback={<LoadingBlock label="Loading attendance…" />}>
      <AttendanceContent />
    </Suspense>
  );
}
