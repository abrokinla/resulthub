'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { AdminAnalyticsPanel } from '@/components/analytics/admin-analytics';
import { TeacherAnalyticsPanel } from '@/components/analytics/teacher-analytics';
import { Icon } from '@/components/icons';
import { Alert, Badge, Button, Card, CardHeader, LoadingBlock, PageHeader, StatCard } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { formatDate, formatMoney, termLabel } from '@/lib/format';
import type {
  AdminAnalytics,
  AttendanceReminder,
  ClassGroup,
  ClassResults,
  ClassSubject,
  FinanceSummary,
  Student,
  TeacherAnalytics,
  Term,
  User,
} from '@/lib/types';

export default function DashboardPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [term, setTerm] = useState<Term | null>(null);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubject[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [staff, setStaff] = useState<User[]>([]);
  const [reminders, setReminders] = useState<AttendanceReminder[]>([]);
  const [reminderDate, setReminderDate] = useState<string | null>(null);
  const [finance, setFinance] = useState<FinanceSummary | null>(null);
  const [myResult, setMyResult] = useState<ClassResults | null>(null);
  const [loadError, setLoadError] = useState('');

  const [adminAnalytics, setAdminAnalytics] = useState<AdminAnalytics | null>(null);
  const [teacherAnalytics, setTeacherAnalytics] = useState<TeacherAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [termFilter, setTermFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');

  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const isStudent = user?.role === 'STUDENT';
  const canFinance = isAdmin || hasModule(user, 'finance');
  const canAttendance = isAdmin || isTeacher || hasModule(user, 'attendance');

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function load() {
      setLoading(true);
      const failures: string[] = [];
      const jobs: Promise<unknown>[] = [];
      const loadInto = <T,>(path: string, label: string, apply: (data: T) => void) => {
        jobs.push(
          api
            .get<T>(path)
            .then((data) => {
              if (active) apply(data);
            })
            .catch((err) => {
              if (active) failures.push(`${label}: ${err instanceof Error ? err.message : 'failed to load'}`);
            }),
        );
      };
      loadInto<Term | null>('/terms/current/', 'Current term', (data) => setTerm(data));
      const canSeeClasses =
        isAdmin || isTeacher || hasModule(user, 'academics') || hasModule(user, 'students');
      if (!isStudent && canSeeClasses) {
        loadInto<ClassGroup[]>('/classes/', 'Classes', (data) => setClasses(data));
      }
      if (isTeacher) {
        loadInto<ClassSubject[]>('/class-subjects/', 'Subjects teaching', (data) => setClassSubjects(data));
      }
      if (isAdmin || isTeacher || hasModule(user, 'students')) {
        loadInto<Student[]>('/students/', 'Students', (data) => setStudents(data));
      }
      if (isAdmin) {
        loadInto<User[]>('/users/', 'Teachers & staff', (data) => setStaff(data.filter((item) => item.role !== 'STUDENT')));
      }
      if (canAttendance) {
        loadInto<{ date: string | null; reminders: AttendanceReminder[] }>('/attendance/reminders/', 'Attendance reminders', (data) => {
          setReminders(data.reminders || []);
          setReminderDate(data.date);
        });
      }
      if (canFinance) {
        loadInto<FinanceSummary>('/finance/summary/', 'Finance summary', (data) => setFinance(data));
      }
      if (isStudent) {
        loadInto<ClassResults>('/assessment/results/my/', 'My results', (data) => setMyResult(data));
      }
      await Promise.allSettled(jobs);
      if (active) {
        setLoadError(failures.length ? `Some dashboard data could not be loaded. ${failures.join(' ')}` : '');
        setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user, isAdmin, isTeacher, isStudent, canAttendance, canFinance]);

  useEffect(() => {
    if (!user || (user.role !== 'ADMIN' && user.role !== 'TEACHER')) return;
    const activeUser = user;
    let active = true;
    async function loadAnalytics() {
      setAnalyticsLoading(true);
      try {
        if (activeUser.role === 'ADMIN') {
          const data = await api.get<AdminAnalytics>(
            `/analytics/admin/${qs({ term: termFilter, class_group: classFilter })}`,
          );
          if (!active) return;
          setAdminAnalytics(data);
        } else {
          const data = await api.get<TeacherAnalytics>(
            `/analytics/teacher/${qs({
              term: termFilter,
              class_group: classFilter,
              class_subject: subjectFilter,
            })}`,
          );
          if (!active) return;
          setTeacherAnalytics(data);
        }
        setAnalyticsError('');
      } catch (err) {
        if (active) {
          setAnalyticsError(
            err instanceof Error ? err.message : 'Analytics could not be loaded.',
          );
        }
      } finally {
        if (active) setAnalyticsLoading(false);
      }
    }
    loadAnalytics();
    return () => {
      active = false;
    };
  }, [user, termFilter, classFilter, subjectFilter]);

  const classTeacherClasses = useMemo(
    () => classes.filter((item) => item.class_teacher === user?.id),
    [classes, user?.id],
  );
  const includesClassTeacherSubjects = useMemo(() => {
    const ledSections = new Set(['NURSERY', 'PRIMARY']);
    return classes.some((item) => item.class_teacher === user?.id && ledSections.has(item.section));
  }, [classes, user?.id]);
  const mySubjects = useMemo(() => {
    const ledSections = new Set(['NURSERY', 'PRIMARY']);
    const classTeacherClassIds = new Set(
      classes
        .filter((item) => item.class_teacher === user?.id && ledSections.has(item.section))
        .map((item) => item.id),
    );
    return classSubjects.filter(
      (item) => item.teacher === user?.id || classTeacherClassIds.has(item.class_group),
    );
  }, [classSubjects, classes, user?.id]);

  function handleTeacherClassChange(value: string) {
    setClassFilter(value);
    if (subjectFilter) {
      const selected = teacherAnalytics?.filters.options.class_subjects.find(
        (item) => item.id === subjectFilter,
      );
      if (selected && value && selected.class_group !== value) {
        setSubjectFilter('');
      }
    }
  }

  function handleTeacherSubjectChange(value: string) {
    setSubjectFilter(value);
    if (value) {
      const selected = teacherAnalytics?.filters.options.class_subjects.find(
        (item) => item.id === value,
      );
      if (selected) setClassFilter(selected.class_group);
    }
  }

  if (!user) return null;

  const firstName = user.name.split(' ')[0];
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';
  const activeStudents = students.filter((item) => item.status === 'ACTIVE').length;

  return (
    <div>
      <PageHeader
        title={`${greeting}, ${firstName}`}
        subtitle={`${user.school?.name || 'Your school'}${term ? ` · ${termLabel(term.name)} ${term.academic_year}` : ''}`}
        actions={
          term ? (
            <Badge tone="brand">
              <Icon name="clock" className="h-3.5 w-3.5" />
              Week {Math.max(1, Math.min(term.total_weeks, Math.ceil((Math.max(0, (new Date().getTime() - new Date(`${term.start_date}T00:00:00`).getTime()) / 86400000) + 1) / 7)))} of {term.total_weeks}
              {term.mid_term_week ? ` · Mid-term W${term.mid_term_week}` : ''}
            </Badge>
          ) : undefined
        }
      />

      {loading ? (
        <LoadingBlock label="Preparing your dashboard…" />
      ) : (
        <div className="space-y-6">
          {loadError && (
            <Alert tone="warning" title="Some dashboard data is unavailable" onClose={() => setLoadError('')}>
              {loadError} Figures shown may be incomplete. Refresh to try again.
            </Alert>
          )}
          {canAttendance && reminders.length > 0 && (
            <Card className="border-amber-200 bg-amber-50/60">
              <div className="flex flex-col gap-3 p-5">
                <div className="flex items-start gap-3">
                  <div className="rounded-lg bg-amber-100 p-2 text-amber-700">
                    <Icon name="warning" className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-amber-900">
                      Attendance not marked{reminderDate ? ` for ${formatDate(reminderDate)}` : ''}
                    </h2>
                    <p className="mt-0.5 text-sm text-amber-800">
                      {reminders.length === 1
                        ? 'One class is waiting for attendance.'
                        : `${reminders.length} classes are waiting for attendance.`}{' '}
                      Mark it before the day ends.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pl-0 sm:pl-12">
                  {reminders.slice(0, 6).map((reminder) => (
                    <Link
                      key={reminder.class_group_id}
                      href={`/attendance?class=${reminder.class_group_id}${reminder.date ? `&date=${reminder.date}` : ''}`}
                      className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-900 shadow-sm hover:bg-amber-100"
                    >
                      {reminder.class_name}
                      <Icon name="chevron" className="h-3.5 w-3.5" />
                    </Link>
                  ))}
                </div>
              </div>
            </Card>
          )}

          {isStudent && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Registration number" value={user.student?.reg_number || '—'} tone="brand" icon={<Icon name="students" className="h-5 w-5" />} />
                <StatCard label="Class" value={user.student?.class_name || '—'} tone="brand" icon={<Icon name="classes" className="h-5 w-5" />} />
                <StatCard label="Subjects" value={myResult?.subjects.length ?? '—'} icon={<Icon name="subjects" className="h-5 w-5" />} />
                <StatCard
                  label="Average"
                  value={myResult?.students[0]?.average != null ? `${myResult.students[0].average}%` : '—'}
                  hint={myResult?.students[0]?.position ? `Position ${myResult.students[0].position}` : undefined}
                  tone="green"
                  icon={<Icon name="results" className="h-5 w-5" />}
                />
              </div>
              <Card>
                <CardHeader
                  title="My results"
                  subtitle={term ? `${termLabel(term.name)} · ${term.academic_year}` : 'Current term'}
                  action={
                    <Link href="/results">
                      <Button variant="soft" size="sm">View full result</Button>
                    </Link>
                  }
                />
                <div className="p-5">
                  {myResult && myResult.students[0] ? (
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="rounded-lg bg-slate-50 p-4">
                        <p className="text-xs text-slate-500">Total score</p>
                        <p className="mt-1 text-2xl font-semibold text-slate-900">{myResult.students[0].total_score ?? '—'}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-4">
                        <p className="text-xs text-slate-500">Average</p>
                        <p className="mt-1 text-2xl font-semibold text-slate-900">{myResult.students[0].average != null ? `${myResult.students[0].average}%` : '—'}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-4">
                        <p className="text-xs text-slate-500">Grade</p>
                        <p className="mt-1 text-2xl font-semibold text-slate-900">{myResult.students[0].grade ?? '—'}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">Your results will appear here once scores are entered.</p>
                  )}
                </div>
              </Card>
            </>
          )}

          {isAdmin && (
            <>
              {analyticsError && (
                <Alert tone="warning" title="Analytics could not be updated" onClose={() => setAnalyticsError('')}>
                  {analyticsError}
                </Alert>
              )}
              <AdminAnalyticsPanel
                data={adminAnalytics}
                loading={analyticsLoading}
                termValue={termFilter}
                classValue={classFilter}
                onTermChange={(value) => setTermFilter(value)}
                onClassChange={(value) => setClassFilter(value)}
              />
              <div className="grid gap-5 lg:grid-cols-2">
                <Card>
                  <CardHeader title="Quick actions" subtitle="Set up your school in the right order." />
                  <div className="grid gap-2 p-5 sm:grid-cols-2">
                    {[
                      { href: '/terms', label: 'Manage terms', icon: 'terms' as const },
                      { href: '/classes', label: 'Create classes', icon: 'classes' as const },
                      { href: '/staff', label: 'Add teachers & staff', icon: 'staff' as const },
                      { href: '/subjects', label: 'Set up subjects', icon: 'subjects' as const },
                      { href: '/students', label: 'Register students', icon: 'students' as const },
                      { href: '/scores', label: 'Enter scores', icon: 'scores' as const },
                      { href: '/curriculum', label: 'Plan curriculum', icon: 'curriculum' as const },
                      { href: '/finance', label: 'Open finance', icon: 'finance' as const },
                    ].map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
                      >
                        <Icon name={item.icon} className="h-4 w-4" />
                        {item.label}
                      </Link>
                    ))}
                  </div>
                </Card>
                <Card>
                  <CardHeader
                    title="Classes overview"
                    subtitle={`${classes.length} class${classes.length === 1 ? '' : 'es'} · ${activeStudents} active student${activeStudents === 1 ? '' : 's'} · ${staff.length} teacher${staff.length === 1 ? '' : 's'} & staff`}
                    action={
                      <Link href="/classes">
                        <Button variant="ghost" size="sm">View all</Button>
                      </Link>
                    }
                  />
                  <div className="divide-y divide-slate-100">
                    {classes.slice(0, 6).map((item) => (
                      <Link key={item.id} href={`/classes/${item.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                        <div>
                          <p className="text-sm font-medium text-slate-800">{item.name}</p>
                          <p className="text-xs text-slate-500">
                            {item.class_teacher_name ? `Class teacher: ${item.class_teacher_name}` : 'No class teacher assigned'}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-500">
                          <span>{item.student_count} students</span>
                          <Icon name="chevron" className="h-4 w-4" />
                        </div>
                      </Link>
                    ))}
                    {classes.length === 0 && (
                      <div className="px-5 py-8 text-center text-sm text-slate-500">No classes yet. Create your first class to get started.</div>
                    )}
                  </div>
                </Card>
              </div>
            </>
          )}

          {isTeacher && (
            <>
              {analyticsError && (
                <Alert tone="warning" title="Analytics could not be updated" onClose={() => setAnalyticsError('')}>
                  {analyticsError}
                </Alert>
              )}
              <TeacherAnalyticsPanel
                data={teacherAnalytics}
                loading={analyticsLoading}
                termValue={termFilter}
                classValue={classFilter}
                subjectValue={subjectFilter}
                onTermChange={(value) => setTermFilter(value)}
                onClassChange={handleTeacherClassChange}
                onSubjectChange={handleTeacherSubjectChange}
              />
              <div className="grid gap-5 lg:grid-cols-2">
                <Card>
                  <CardHeader title="My classes" subtitle="Classes where you teach or lead." />
                  <div className="divide-y divide-slate-100">
                    {classes.map((item) => (
                      <Link key={item.id} href={`/classes/${item.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                        <div>
                          <p className="text-sm font-medium text-slate-800">{item.name}</p>
                          <p className="text-xs text-slate-500">
                            {item.class_teacher === user.id ? 'You are class teacher' : 'Subject teacher'} · {item.student_count} students
                          </p>
                        </div>
                        <Icon name="chevron" className="h-4 w-4 text-slate-400" />
                      </Link>
                    ))}
                    {classes.length === 0 && (
                      <p className="px-5 py-8 text-center text-sm text-slate-500">You have not been assigned to any class yet. Contact your school admin.</p>
                    )}
                  </div>
                </Card>
                <Card>
                  <CardHeader
                    title="My subjects"
                    subtitle={includesClassTeacherSubjects ? 'Subjects you teach, plus subjects in the primary/nursery class you lead.' : 'Score entry and curriculum shortcuts for subjects you teach.'}
                  />
                  <div className="divide-y divide-slate-100">
                    {mySubjects.slice(0, 8).map((item) => (
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                        <div>
                          <p className="text-sm font-medium text-slate-800">{item.subject_name}</p>
                          <p className="text-xs text-slate-500">{item.class_name} · {item.student_count} students</p>
                        </div>
                        <div className="flex gap-1.5">
                          <Link href={`/scores?class_subject=${item.id}`}>
                            <Button variant="secondary" size="sm">Scores</Button>
                          </Link>
                          <Link href={`/questions?class_subject=${item.id}`}>
                            <Button variant="ghost" size="sm">Questions</Button>
                          </Link>
                        </div>
                      </div>
                    ))}
                    {mySubjects.length === 0 && (
                      <p className="px-5 py-8 text-center text-sm text-slate-500">No subjects assigned yet.</p>
                    )}
                  </div>
                </Card>
              </div>
              {classTeacherClasses.length > 0 && (
                <Card>
                  <CardHeader
                    title="Class teacher tools"
                    subtitle="Register students, mark attendance and publish results for your class."
                    action={
                      reminders.length > 0 && reminderDate ? (
                        <Link href={`/attendance?class=${reminders[0].class_group_id}&date=${reminders[0].date}`}>
                          <Button size="sm">Mark attendance</Button>
                        </Link>
                      ) : undefined
                    }
                  />
                  <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
                    {classTeacherClasses.map((item) => (
                      <div key={item.id} className="rounded-lg border border-slate-200 p-4">
                        <p className="font-medium text-slate-900">{item.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{item.student_count} students · {item.subject_count} subjects</p>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <Link href={`/classes/${item.id}`}><Button variant="secondary" size="sm">Students</Button></Link>
                          <Link href={`/attendance?class=${item.id}`}><Button variant="secondary" size="sm">Attendance</Button></Link>
                          <Link href={`/results?class_group=${item.id}`}><Button variant="secondary" size="sm">Results</Button></Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </>
          )}

          {!isAdmin && !isTeacher && !isStudent && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {hasModule(user, 'students') && <StatCard label="Students" value={students.length} tone="brand" icon={<Icon name="students" className="h-5 w-5" />} />}
              {hasModule(user, 'academics') && <StatCard label="Classes" value={classes.length} icon={<Icon name="classes" className="h-5 w-5" />} />}
              {canFinance && finance && <StatCard label="Fees collected" value={formatMoney(finance.collected)} tone="green" icon={<Icon name="finance" className="h-5 w-5" />} />}
              {canAttendance && <StatCard label="Attendance pending" value={reminders.length} tone={reminders.length ? 'amber' : 'green'} icon={<Icon name="attendance" className="h-5 w-5" />} />}
            </div>
          )}

          {term && (
            <Alert tone="info" title="Current term">
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>{termLabel(term.name)} · {term.academic_year}</span>
                <span>{formatDate(term.start_date)} to {formatDate(term.end_date)}</span>
                <span className="inline-flex items-center gap-1 font-medium text-rose-700">
                  <Icon name="warning" className="h-3.5 w-3.5" />
                  Mid-term: {formatDate(term.mid_term_date)} (Week {term.mid_term_week})
                </span>
              </span>
            </Alert>
          )}
        </div>
      )}
    </div>
  );
}
