export function formatMoney(value: string | number | null | undefined): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) return '₦0.00';
  return `₦${number.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function todayInput(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function defaultAcademicYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  return now.getMonth() >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

export function latestWeekdayInput(): string {
  const day = new Date();
  while (day.getDay() === 0 || day.getDay() === 6) {
    day.setDate(day.getDate() - 1);
  }
  const year = day.getFullYear();
  const month = String(day.getMonth() + 1).padStart(2, '0');
  const date = String(day.getDate()).padStart(2, '0');
  return `${year}-${month}-${date}`;
}

export function latestWeekday(): string {
  return latestWeekdayInput();
}

export function addDays(dateText: string, days: number): Date {
  const date = new Date(`${dateText}T00:00:00`);
  date.setDate(date.getDate() + days);
  return date;
}

export function toDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface TermMetaPreview {
  totalDays: number;
  totalWeeks: number;
  midTermDate: string;
  midTermWeek: number;
  weeks: { number: number; startDate: string; endDate: string; isMidterm: boolean }[];
}

export function computeTermMeta(startDate: string, endDate: string): TermMetaPreview | null {
  if (!startDate || !endDate) return null;
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;
  const totalDays = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
  const totalWeeks = Math.max(1, Math.ceil(totalDays / 7));
  const midOffset = Math.floor((totalDays - 1) / 2);
  const midDate = new Date(start.getTime() + midOffset * 86400000);
  const midTermWeek = Math.max(1, Math.min(totalWeeks, Math.floor(midOffset / 7) + 1));
  const weeks = [];
  for (let i = 1; i <= totalWeeks; i += 1) {
    const weekStart = new Date(start.getTime() + (i - 1) * 7 * 86400000);
    const weekEndUncapped = new Date(weekStart.getTime() + 6 * 86400000);
    const weekEnd = weekEndUncapped > end ? end : weekEndUncapped;
    weeks.push({
      number: i,
      startDate: toDateInput(weekStart),
      endDate: toDateInput(weekEnd),
      isMidterm: i === midTermWeek,
    });
  }
  return {
    totalDays,
    totalWeeks,
    midTermDate: toDateInput(midDate),
    midTermWeek,
    weeks,
  };
}

export function sectionLabel(section: string): string {
  switch (section) {
    case 'NURSERY':
      return 'Nursery';
    case 'PRIMARY':
      return 'Primary';
    case 'JUNIOR_SECONDARY':
      return 'Junior Secondary';
    case 'SENIOR_SECONDARY':
      return 'Senior Secondary';
    default:
      return section;
  }
}

export function termLabel(name: string): string {
  switch (name) {
    case 'FIRST':
      return 'First Term';
    case 'SECOND':
      return 'Second Term';
    case 'THIRD':
      return 'Third Term';
    default:
      return name;
  }
}

export function roleLabel(role: string): string {
  switch (role) {
    case 'ADMIN':
      return 'School Admin';
    case 'STAFF':
      return 'Staff';
    case 'TEACHER':
      return 'Teacher';
    case 'STUDENT':
      return 'Student';
    default:
      return role;
  }
}

export const MODULE_OPTIONS = [
  { key: 'students', label: 'Students' },
  { key: 'academics', label: 'Classes & Subjects' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'results', label: 'Results & Scores' },
  { key: 'finance', label: 'Finance' },
  { key: 'questionbank', label: 'Question Bank' },
];

export function permissionLabel(key: string): string {
  return MODULE_OPTIONS.find((item) => item.key === key)?.label || key;
}

export function copyText(text: string) {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => undefined);
  }
}
