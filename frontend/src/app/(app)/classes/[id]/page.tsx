'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Icon } from '@/components/icons';
import { StudentFormModal } from '@/components/student-form-modal';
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
  Modal,
  PageHeader,
  Select,
} from '@/components/ui';
import { api, qs } from '@/lib/api';
import { hasModule, useAuth } from '@/lib/auth';
import { copyText, sectionLabel } from '@/lib/format';
import type { ClassGroup, ClassSubject, Student, Subject, User } from '@/lib/types';

const SECTIONS: ClassGroup['section'][] = ['NURSERY', 'PRIMARY', 'JUNIOR_SECONDARY', 'SENIOR_SECONDARY'];

export default function ClassDetailPage() {
  const params = useParams();
  const classId = String(params?.id || '');
  const { user, refreshMe } = useAuth();

  const [classGroup, setClassGroup] = useState<ClassGroup | null>(null);
  const [allClasses, setAllClasses] = useState<ClassGroup[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [offerings, setOfferings] = useState<ClassSubject[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [teachers, setTeachers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [credentials, setCredentials] = useState<{ label: string; regNumber?: string; password: string } | null>(null);

  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [offeringModalOpen, setOfferingModalOpen] = useState(false);
  const [editingOffering, setEditingOffering] = useState<ClassSubject | null>(null);
  const [offeringForm, setOfferingForm] = useState({ subject: '', teacher: '' });
  const [offeringError, setOfferingError] = useState('');
  const [offeringSaving, setOfferingSaving] = useState(false);
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [classForm, setClassForm] = useState({ name: '', section: 'PRIMARY' as ClassGroup['section'], order: 0, class_teacher: '' });
  const [classError, setClassError] = useState('');
  const [classSaving, setClassSaving] = useState(false);

  const isAdmin = user?.role === 'ADMIN';
  const isTeacher = user?.role === 'TEACHER';
  const canAccess = isAdmin || isTeacher || hasModule(user, 'academics') || hasModule(user, 'students');
  const canManageAcademics = isAdmin || hasModule(user, 'academics');
  const canManageStudents = isAdmin || hasModule(user, 'students');
  const isClassTeacher = !!user && classGroup?.class_teacher === user.id;
  const canRegisterStudents = canManageStudents || (user?.role === 'TEACHER' && isClassTeacher);

  const load = useCallback(async () => {
    if (!classId || !canAccess) return;
    setLoading(true);
    try {
      const [cg, roster, offered, subjectList, classList] = await Promise.all([
        api.get<ClassGroup>(`/classes/${classId}/`),
        api.get<Student[]>(`/students/${qs({ class_group: classId })}`),
        api.get<ClassSubject[]>(`/class-subjects/${qs({ class_group: classId })}`),
        api.get<Subject[]>('/subjects/'),
        api.get<ClassGroup[]>('/classes/').catch(() => [] as ClassGroup[]),
      ]);
      setClassGroup(cg);
      setAllClasses(classList.length > 0 ? classList : [cg]);
      setStudents(roster);
      setOfferings(offered);
      setSubjects(subjectList);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load class. It may not exist or you may not have access.');
    } finally {
      setLoading(false);
    }
  }, [classId, canAccess]);

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      return;
    }
    load();
  }, [load, canAccess]);

  useEffect(() => {
    if (isAdmin && canAccess) {
      api.get<User[]>('/users/?role=TEACHER').then(setTeachers).catch(() => setTeachers([]));
    }
  }, [isAdmin, canAccess]);

  const availableSubjects = useMemo(
    () => subjects.filter((subject) => !offerings.some((item) => item.subject === subject.id)),
    [subjects, offerings],
  );

  if (!canAccess) {
    return (
      <div>
        <PageHeader title="Class" />
        <Alert tone="warning">Class records are available to school admins, teachers and authorised staff.</Alert>
        <div className="mt-4">
          <Link href="/dashboard"><Button variant="secondary">Back to dashboard</Button></Link>
        </div>
      </div>
    );
  }

  if (loading) return <LoadingBlock label="Loading class…" />;

  if (loadError || !classGroup) {
    return (
      <div>
        <PageHeader title="Class" />
        <Alert tone="danger">{loadError || 'Class not found.'}</Alert>
        <div className="mt-4">
          <Link href="/classes"><Button variant="secondary">Back to classes</Button></Link>
        </div>
      </div>
    );
  }

  async function handleStudentSaved(student: Student, initialPassword?: string, created?: boolean) {
    setActionError('');
    setNotice(created ? 'Student registered.' : 'Student saved.');
    if (initialPassword) {
      setCredentials({ label: `${student.full_name} (${student.reg_number})`, regNumber: student.reg_number, password: initialPassword });
    }
    await load();
  }

  async function resetPassword(student: Student) {
    if (!window.confirm(`Reset password for ${student.full_name}?`)) return;
    setActionError('');
    setNotice('');
    try {
      const data = await api.post<{ initial_password: string }>(`/students/${student.id}/reset-password/`);
      setCredentials({ label: `${student.full_name} (${student.reg_number})`, regNumber: student.reg_number, password: data.initial_password });
      setNotice('Password reset successfully.');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reset password.');
    }
  }

  async function deleteStudent(student: Student) {
    if (!window.confirm(`Remove ${student.full_name} and their login account? This cannot be undone.`)) return;
    setActionError('');
    setNotice('');
    try {
      await api.delete(`/students/${student.id}/`);
      setNotice('Student removed.');
      await load();
      await refreshMe();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to remove student.');
    }
  }

  function openOfferingModal(offering?: ClassSubject) {
    setOfferingError('');
    setActionError('');
    if (offering) {
      setEditingOffering(offering);
      setOfferingForm({ subject: offering.subject, teacher: offering.teacher || '' });
    } else {
      setEditingOffering(null);
      setOfferingForm({ subject: availableSubjects[0]?.id || '', teacher: '' });
    }
    setOfferingModalOpen(true);
  }

  async function saveOffering(event: React.FormEvent) {
    event.preventDefault();
    setOfferingError('');
    if (editingOffering && !isAdmin) {
      setOfferingError('Only school admins can change subject offerings.');
      return;
    }
    if (!offeringForm.subject) {
      setOfferingError('Select a subject.');
      return;
    }
    setOfferingSaving(true);
    try {
      if (editingOffering) {
        await api.patch(`/class-subjects/${editingOffering.id}/`, { teacher: offeringForm.teacher || null });
        setNotice('Subject offering updated.');
      } else {
        await api.post('/class-subjects/', {
          class_group: classId,
          subject: offeringForm.subject,
          teacher: offeringForm.teacher || null,
        });
        setNotice('Subject added to class. All current students are enrolled automatically.');
      }
      setOfferingModalOpen(false);
      await load();
    } catch (err) {
      setOfferingError(err instanceof Error ? err.message : 'Unable to save subject offering.');
    } finally {
      setOfferingSaving(false);
    }
  }

  async function deleteOffering(offering: ClassSubject) {
    if (!window.confirm(`Remove ${offering.subject_name} from ${classGroup?.name}? Scores and questions linked to this offering may be affected.`)) return;
    setActionError('');
    setNotice('');
    try {
      await api.delete(`/class-subjects/${offering.id}/`);
      setNotice('Subject offering removed.');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to remove subject offering.');
    }
  }

  function openClassModal() {
    if (!classGroup) return;
    setActionError('');
    setClassForm({
      name: classGroup.name,
      section: classGroup.section,
      order: classGroup.order,
      class_teacher: classGroup.class_teacher || '',
    });
    setClassError('');
    setClassModalOpen(true);
  }

  async function saveClass(event: React.FormEvent) {
    event.preventDefault();
    if (!classGroup) return;
    setClassError('');
    if (!classForm.name.trim()) {
      setClassError('Class name is required.');
      return;
    }
    setClassSaving(true);
    setActionError('');
    setNotice('');
    try {
      const payload: Record<string, unknown> = {
        name: classForm.name.trim(),
        section: classForm.section,
        order: Number(classForm.order) || 0,
      };
      if (isAdmin) payload.class_teacher = classForm.class_teacher || null;
      await api.patch(`/classes/${classGroup.id}/`, payload);
      setClassModalOpen(false);
      setNotice('Class details updated.');
      await load();
      await refreshMe();
    } catch (err) {
      setClassError(err instanceof Error ? err.message : 'Unable to update class.');
    } finally {
      setClassSaving(false);
    }
  }

  return (
    <div>
      <div className="mb-3">
        <Link href="/classes" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-brand-700">
          <Icon name="chevron" className="h-3.5 w-3.5 rotate-180" />
          All classes
        </Link>
      </div>
      <PageHeader
        title={classGroup.name}
        subtitle={`${sectionLabel(classGroup.section)} · ${classGroup.class_teacher_name ? `Class teacher: ${classGroup.class_teacher_name}` : 'No class teacher assigned'} · ${students.length} students · ${offerings.length} subjects`}
        actions={
          <>
            <Link href={`/attendance?class=${classGroup.id}`}><Button variant="secondary" size="sm"><Icon name="attendance" className="h-4 w-4" />Attendance</Button></Link>
            <Link href={`/scores?class=${classGroup.id}`}><Button variant="secondary" size="sm"><Icon name="scores" className="h-4 w-4" />Scores</Button></Link>
            <Link href={`/results?class_group=${classGroup.id}`}><Button variant="secondary" size="sm"><Icon name="results" className="h-4 w-4" />Results</Button></Link>
            {canManageAcademics && (
              <Button variant="secondary" size="sm" onClick={openClassModal}><Icon name="edit" className="h-4 w-4" />Edit class</Button>
            )}
          </>
        }
      />

      {notice && <Alert tone="success" className="mb-5" onClose={() => setNotice('')}>{notice}</Alert>}
      {actionError && <Alert tone="danger" className="mb-5" onClose={() => setActionError('')}>{actionError}</Alert>}
      {credentials && (
        <Alert tone="info" title="Student login credentials" className="mb-5" onClose={() => setCredentials(null)}>
          <p className="text-sm">Share these details with the parent or student. The password is not shown again.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-white px-3 py-2 font-mono text-sm text-slate-800">
            <span>{credentials.label}</span>
            {credentials.regNumber && <span className="text-slate-500">Reg: {credentials.regNumber}</span>}
            <span className="font-semibold">Password: {credentials.password}</span>
            <button type="button" onClick={() => copyText(credentials.password)} className="ml-auto rounded-md px-2 py-1 text-xs font-sans font-medium text-brand-700 hover:bg-brand-50">
              Copy password
            </button>
          </div>
        </Alert>
      )}

      <div className="space-y-5">
        <Card>
          <CardHeader
            title="Students"
            subtitle="Every student requires a parent or guardian phone number."
            action={canRegisterStudents ? <Button size="sm" onClick={() => { setEditingStudent(null); setStudentModalOpen(true); }}><Icon name="plus" className="h-4 w-4" />Register student</Button> : undefined}
          />
          {students.length === 0 ? (
            <EmptyState
              title="No students in this class yet"
              description={canRegisterStudents ? 'Register students to start tracking attendance and results.' : 'The class teacher or school admin can register students.'}
              action={canRegisterStudents ? <Button onClick={() => { setEditingStudent(null); setStudentModalOpen(true); }}>Register first student</Button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Student</th>
                    <th className="px-5 py-3 font-medium">Parent / guardian phone</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Account</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((student) => (
                    <tr key={student.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{student.full_name}</p>
                        <p className="text-xs text-slate-500">{student.reg_number}</p>
                        {student.parent_name && <p className="mt-0.5 text-xs text-slate-400">Parent: {student.parent_name}</p>}
                      </td>
                      <td className="px-5 py-3 text-slate-700">{student.parent_phone}</td>
                      <td className="px-5 py-3"><Badge tone={student.status === 'ACTIVE' ? 'green' : 'slate'}>{student.status === 'ACTIVE' ? 'Active' : 'Inactive'}</Badge></td>
                      <td className="px-5 py-3"><Badge tone={student.has_account ? 'brand' : 'amber'}>{student.has_account ? 'Login active' : 'No login yet'}</Badge></td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1">
                          {canRegisterStudents && (
                            <Button variant="ghost" size="sm" onClick={() => { setEditingStudent(student); setStudentModalOpen(true); }}><Icon name="edit" className="h-3.5 w-3.5" />Edit</Button>
                          )}
                          {canRegisterStudents && (
                            <Button variant="ghost" size="sm" onClick={() => resetPassword(student)}>Reset password</Button>
                          )}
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

        <Card>
          <CardHeader
            title="Subjects offered"
            subtitle="Subjects are created once and can be offered by multiple classes. Assign a subject teacher to each offering."
            action={canManageAcademics ? <Button size="sm" onClick={() => openOfferingModal()}><Icon name="plus" className="h-4 w-4" />Add subject</Button> : undefined}
          />
          {offerings.length === 0 ? (
            <EmptyState
              title="No subjects offered yet"
              description={canManageAcademics ? 'Add at least one subject so teachers can record scores and manage curriculum.' : 'The school admin or academics staff will add subjects to this class.'}
              action={canManageAcademics ? <Button onClick={() => openOfferingModal()}>Add first subject</Button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Subject</th>
                    <th className="px-5 py-3 font-medium">Subject teacher</th>
                    <th className="px-5 py-3 font-medium">Students</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {offerings.map((offering) => (
                    <tr key={offering.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{offering.subject_name}</p>
                        {offering.subject_code && <p className="text-xs text-slate-500">{offering.subject_code}</p>}
                      </td>
                      <td className="px-5 py-3 text-slate-700">{offering.teacher_name || <span className="text-slate-400">Not assigned</span>}</td>
                      <td className="px-5 py-3 text-slate-700">{offering.student_count}</td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1">
                          <Link href={`/scores?class_subject=${offering.id}`}><Button variant="ghost" size="sm">Scores</Button></Link>
                          <Link href={`/curriculum?class_subject=${offering.id}`}><Button variant="ghost" size="sm">Curriculum</Button></Link>
                          <Link href={`/questions?class_subject=${offering.id}`}><Button variant="ghost" size="sm">Questions</Button></Link>
                          {isAdmin && (
                            <Button variant="ghost" size="sm" onClick={() => openOfferingModal(offering)}><Icon name="edit" className="h-3.5 w-3.5" /></Button>
                          )}
                          {canManageAcademics && (
                            <Button variant="ghost" size="sm" className="text-rose-600 hover:bg-rose-50" onClick={() => deleteOffering(offering)}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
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
      </div>

      <StudentFormModal
        open={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        onSaved={handleStudentSaved}
        student={editingStudent}
        classes={allClasses.length > 0 ? allClasses : [classGroup]}
        fixedClassGroup={classId}
      />

      <Modal open={offeringModalOpen} title={editingOffering ? `Edit ${editingOffering.subject_name}` : 'Add subject to class'} onClose={() => setOfferingModalOpen(false)}>
        <form onSubmit={saveOffering} className="space-y-4">
          {offeringError && <Alert tone="danger">{offeringError}</Alert>}
          {!editingOffering && (
            <Field label="Subject" htmlFor="offering-subject" required hint="Create subjects in the Subjects page first.">
              <Select id="offering-subject" value={offeringForm.subject} onChange={(event) => setOfferingForm((prev) => ({ ...prev, subject: event.target.value }))}>
                <option value="">Select a subject</option>
                {availableSubjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>{subject.name}</option>
                ))}
              </Select>
            </Field>
          )}
          {!editingOffering && availableSubjects.length === 0 && (
            <Alert tone="info">All existing subjects are already offered in this class. <Link href="/subjects" className="font-semibold underline">Manage subjects</Link></Alert>
          )}
          <Field label="Subject teacher" htmlFor="offering-teacher" hint={isAdmin ? 'Teachers log in and record scores for students offering their subject.' : 'Only school admins can assign teachers.'}>
            {isAdmin ? (
              <Select id="offering-teacher" value={offeringForm.teacher} onChange={(event) => setOfferingForm((prev) => ({ ...prev, teacher: event.target.value }))}>
                <option value="">Unassigned</option>
                {teachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>{teacher.name} ({teacher.phone})</option>
                ))}
              </Select>
            ) : (
              <Input disabled value={editingOffering?.teacher_name || 'No teacher assigned'} />
            )}
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOfferingModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={offeringSaving}>{editingOffering ? 'Save changes' : 'Add subject'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={classModalOpen} title="Edit class" onClose={() => setClassModalOpen(false)}>
        <form onSubmit={saveClass} className="space-y-4">
          {classError && <Alert tone="danger">{classError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Class name" htmlFor="detail-class-name" required className="sm:col-span-2">
              <Input id="detail-class-name" value={classForm.name} onChange={(event) => setClassForm((prev) => ({ ...prev, name: event.target.value }))} />
            </Field>
            <Field label="Section" htmlFor="detail-class-section" required>
              <Select id="detail-class-section" value={classForm.section} onChange={(event) => setClassForm((prev) => ({ ...prev, section: event.target.value as ClassGroup['section'] }))}>
                {SECTIONS.map((section) => <option key={section} value={section}>{sectionLabel(section)}</option>)}
              </Select>
            </Field>
            <Field label="Display order" htmlFor="detail-class-order">
              <Input id="detail-class-order" type="number" min={0} value={classForm.order} onChange={(event) => setClassForm((prev) => ({ ...prev, order: Number(event.target.value) }))} />
            </Field>
            {isAdmin && (
              <Field label="Class teacher" htmlFor="detail-class-teacher" className="sm:col-span-2" hint="One teacher can lead a single class.">
                <Select id="detail-class-teacher" value={classForm.class_teacher} onChange={(event) => setClassForm((prev) => ({ ...prev, class_teacher: event.target.value }))}>
                  <option value="">Unassigned</option>
                  {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name} ({teacher.phone})</option>)}
                </Select>
              </Field>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setClassModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={classSaving}>Save changes</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
