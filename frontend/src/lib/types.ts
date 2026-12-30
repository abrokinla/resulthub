export type Role = 'ADMIN' | 'STAFF' | 'TEACHER' | 'STUDENT';

export interface School {
  id: string;
  name: string;
  slug: string;
  code: string;
  email: string;
  phone: string;
  address: string;
  logo_url?: string | null;
  created_at?: string;
}

export interface StudentProfile {
  id: string;
  reg_number: string;
  class_id: string;
  class_name: string;
  parent_phone: string;
}

export interface User {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  role: Role;
  permissions: string[];
  is_active: boolean;
  created_at: string;
  school?: School | null;
  student?: StudentProfile;
}

export interface TermWeek {
  number: number;
  start_date: string;
  end_date: string;
  is_midterm: boolean;
}

export interface Term {
  id: string;
  name: 'FIRST' | 'SECOND' | 'THIRD';
  academic_year: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  total_weeks: number;
  mid_term_date: string;
  mid_term_week: number;
  weeks: TermWeek[];
  created_at?: string;
  updated_at?: string;
}

export interface ClassGroup {
  id: string;
  name: string;
  section: 'NURSERY' | 'PRIMARY' | 'JUNIOR_SECONDARY' | 'SENIOR_SECONDARY';
  order: number;
  class_teacher: string | null;
  class_teacher_name: string | null;
  student_count: number;
  subject_count: number;
  created_at?: string;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  created_at?: string;
}

export interface ClassSubject {
  id: string;
  class_group: string;
  class_name: string;
  section: string;
  subject: string;
  subject_name: string;
  subject_code: string;
  teacher: string | null;
  teacher_name: string | null;
  student_count: number;
  created_at?: string;
}

export interface Student {
  id: string;
  first_name: string;
  last_name: string;
  full_name: string;
  reg_number: string;
  class_group: string;
  class_name: string;
  section: string;
  parent_phone: string;
  parent_name: string;
  status: 'ACTIVE' | 'INACTIVE';
  has_account: boolean;
  created_at?: string;
  initial_password?: string;
}

export interface CurriculumWeek {
  id: string;
  term: string;
  class_subject: string;
  class_subject_name: string;
  subject_name: string;
  class_name: string;
  week_number: number;
  topic: string;
  is_covered: boolean;
  covered_at: string | null;
  covered_by_name: string | null;
  question_count: number;
  created_at?: string;
}

export interface Question {
  id: string;
  curriculum_week: string;
  class_name?: string;
  subject_name?: string;
  week_number?: number;
  week_topic?: string;
  question_text: string;
  options: string[];
  correct_index: number;
  image_url: string | null;
  created_at?: string;
}

export interface ScoreRow {
  student_id: string;
  student_name: string;
  reg_number: string;
  ca1: number | null;
  ca2: number | null;
  exam: number | null;
  total: number | null;
  grade: string | null;
}

export interface ScoreSheet {
  class_subject: {
    id: string;
    subject_name: string;
    class_name: string;
    section: string;
    is_secondary: boolean;
    teacher_name: string | null;
  };
  term: { id: string; name: string; academic_year: string };
  max_scores: { ca1: number; ca2: number; exam: number; total: number };
  rows: ScoreRow[];
}

export interface ResultSubjectRow {
  class_subject_id: string;
  subject_id: string;
  subject_name: string;
  ca1: number | null;
  ca2: number | null;
  exam: number | null;
  total: number | null;
  grade: string | null;
}

export interface ResultStudent {
  student_id: string;
  name: string;
  reg_number: string;
  subjects: ResultSubjectRow[];
  total_score: number | null;
  average: number | null;
  position: number | null;
  grade: string | null;
}

export interface ClassResults {
  class_group: { id: string; name: string; section: string };
  term: { id: string; name: string; academic_year: string };
  subjects: { id: string; subject_id: string; name: string }[];
  students: ResultStudent[];
}

export interface AttendanceReminder {
  class_group_id: string;
  class_name: string;
  date: string;
}

export interface FinanceSummary {
  term: { id: string; name: string; academic_year: string } | null;
  income: string;
  expenses: string;
  net: string;
  expected: string;
  compulsory_expected: string;
  optional_selected: string;
  discounts_applied: string;
  collected: string;
  outstanding: string;
  students: number;
  fully_paid: number;
  partial: number;
  owing: number;
  no_fee?: number;
}

export interface LedgerFee {
  fee_item_id: string;
  name: string;
  amount: string;
  kind: 'TUITION' | 'ADDITIONAL';
  scope: 'ALL' | 'CLASS' | 'STUDENT';
  is_optional: boolean;
}

export interface LedgerOptionalCharge {
  id: string;
  fee_item_id: string;
  name: string;
  amount: string;
  payment_id: string | null;
}

export interface LedgerDiscount {
  id: string;
  name: string;
  amount: string;
  payment_id: string | null;
}

export interface LedgerRow {
  student_id: string;
  student_name: string;
  reg_number: string;
  class_group: string;
  class_name: string;
  parent_phone: string;
  compulsory: string;
  optional_total: string;
  discount_total: string;
  gross: string;
  expected: string;
  paid: string;
  balance: string;
  status: 'PAID' | 'PARTIAL' | 'OWING' | 'NO_FEE';
  fees: LedgerFee[];
  optional_charges: LedgerOptionalCharge[];
  discounts: LedgerDiscount[];
}

export interface FeeItem {
  id: string;
  term: string;
  term_name?: string;
  class_group: string | null;
  class_name?: string | null;
  student: string | null;
  student_name?: string | null;
  name: string;
  kind: 'TUITION' | 'ADDITIONAL';
  scope: 'ALL' | 'CLASS' | 'STUDENT';
  is_optional: boolean;
  amount: string;
}

export interface AppliedOptionalFee {
  id: string;
  fee_item: string;
  name: string;
  amount: string;
}

export interface AppliedDiscount {
  id: string;
  name: string;
  amount: string;
}

export interface Payment {
  id: string;
  term: string;
  student: string;
  student_name: string;
  class_name: string;
  amount: string;
  method: string;
  reference: string;
  notes: string;
  paid_on: string;
  applied_optional_fees?: AppliedOptionalFee[];
  applied_discounts?: AppliedDiscount[];
}

export interface Discount {
  id: string;
  term: string;
  student: string;
  student_name: string;
  name: string;
  amount: string;
  payment?: string | null;
}

export interface Expense {
  id: string;
  term: string | null;
  category: string;
  description: string;
  amount: string;
  spent_on: string;
}

// Analytics
export interface AnalyticsTermOption {
  id: string;
  name: string;
  name_display: string;
  academic_year: string;
  is_current: boolean;
}

export interface AnalyticsTerm {
  id: string;
  name: string;
  name_display: string;
  academic_year: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  total_weeks: number;
  mid_term_date: string;
  mid_term_week: number;
}

export interface AnalyticsClassOption {
  id: string;
  name: string;
  section: string;
}

export interface AnalyticsClassFilter {
  id: string;
  name: string;
  section: string;
}

export interface AnalyticsSubjectOption {
  id: string;
  class_group: string;
  class_name: string;
  subject_id: string;
  subject_name: string;
  is_class_teacher_scope: boolean;
}

export interface AnalyticsClassSubjectFilter {
  id: string;
  class_group: string;
  class_name: string;
  subject_id: string;
  subject_name: string;
}

export interface AnalyticsGradeCount {
  grade: string;
  count: number;
}

export interface AnalyticsSubjectPerformance {
  class_subject_id: string;
  class_group: string;
  class_name: string;
  subject_name: string;
  subject_id: string;
  average: number | null;
  assessed: number;
  expected: number;
  entered: number;
  completion: number | null;
  pass_rate: number | null;
  distinction_rate: number | null;
}

export interface AnalyticsTermTrendPoint {
  term_id: string;
  label: string;
  short_label: string;
  average: number | null;
  assessed: number;
  is_selected: boolean;
}

export interface AnalyticsFinanceTrendPoint {
  week: number;
  label: string;
  start_date: string;
  end_date: string;
  is_midterm: boolean;
  collected: number;
  expenses: number;
}

export interface AnalyticsOutstandingByClass {
  class_group: string;
  class_name: string;
  expected: number;
  collected: number;
  outstanding: number;
  debtors: number;
  collection_rate: number | null;
}

export interface AnalyticsExpenseCategory {
  category: string;
  amount: number;
}

export interface AdminFinanceAnalytics {
  scope: string | null;
  class_filter_active: boolean;
  collected: string;
  expected: string;
  outstanding: string;
  collection_rate: number | null;
  debtors: number;
  students_with_fees: number;
  school_income: string;
  expenses: string;
  net_cash: string;
  expenses_is_school_wide: boolean;
  net_cash_is_school_wide: boolean;
  trend: AnalyticsFinanceTrendPoint[];
  outstanding_by_class: AnalyticsOutstandingByClass[];
  expense_categories: AnalyticsExpenseCategory[];
}

export interface AnalyticsAttendanceWeek {
  week: number;
  label: string;
  start_date: string;
  end_date: string;
  is_midterm: boolean;
  rate: number | null;
  completeness: number | null;
  marked: number;
  expected: number;
}

export interface AnalyticsAttendance {
  rate: number | null;
  completeness: number | null;
  present: number;
  late: number;
  absent: number;
  marked: number;
  expected: number;
  school_days: number;
  student_count: number;
  weekly: AnalyticsAttendanceWeek[];
}

export interface AnalyticsCurriculumWeek {
  week_number: number;
  exists: boolean;
  is_covered: boolean;
  topic: string;
  is_midterm: boolean;
}

export interface AnalyticsCurriculumSubject {
  class_subject_id: string;
  class_group: string;
  class_name: string;
  subject_name: string;
  covered_weeks: number;
  planned_weeks: number;
  total_weeks: number;
  coverage: number | null;
  expected_weeks: number;
  pace_gap: number | null;
  pace: 'ahead' | 'on_track' | 'behind' | 'not_planned';
  weeks: AnalyticsCurriculumWeek[];
}

export interface AnalyticsCurriculum {
  coverage: number | null;
  covered_weeks: number;
  planned_weeks: number;
  total_weeks: number;
  expected_weeks: number;
  pace_gap: number | null;
  pace: 'ahead' | 'on_track' | 'behind' | 'not_planned';
  subjects_with_plans: number;
  subjects_in_scope: number;
  by_subject: AnalyticsCurriculumSubject[];
}

export interface AdminAcademicsAnalytics {
  current_average: number | null;
  cumulative_average: number | null;
  pass_rate: number | null;
  distinction_rate: number | null;
  pass_threshold: number;
  distinction_threshold: number;
  assessed_students: number;
  total_max: number;
  grade_distribution: AnalyticsGradeCount[];
  subjects: AnalyticsSubjectPerformance[];
  term_trend: AnalyticsTermTrendPoint[];
}

export interface AdminClassScorecard {
  class_group: string;
  class_name: string;
  section: string;
  students: number;
  attendance_rate: number | null;
  attendance_completeness: number | null;
  average_score: number | null;
  cumulative_average: number | null;
  collection_rate: number | null;
  expected: string;
  collected: string;
  outstanding: string;
  debtors: number;
  curriculum_coverage: number | null;
  covered_weeks: number;
}

export interface AdminAnalytics {
  term: AnalyticsTerm | null;
  filters: {
    term_id: string | null;
    class_group: AnalyticsClassFilter | null;
    class_filter_active: boolean;
    options: {
      terms: AnalyticsTermOption[];
      classes: AnalyticsClassOption[];
    };
  };
  overview: {
    students: number;
    classes: number;
    school_students: number;
  };
  finance: AdminFinanceAnalytics;
  attendance: AnalyticsAttendance;
  academics: AdminAcademicsAnalytics;
  curriculum: AnalyticsCurriculum;
  class_scorecards: AdminClassScorecard[];
}

export interface TeacherAcademicsAnalytics {
  average_score: number | null;
  assessed_students: number;
  pass_rate: number | null;
  distinction_rate: number | null;
  assessment_completion: number | null;
  entered_cells: number;
  expected_cells: number;
  pass_threshold: number;
  distinction_threshold: number;
  grade_distribution: AnalyticsGradeCount[];
  subjects: AnalyticsSubjectPerformance[];
  term_trend: AnalyticsTermTrendPoint[];
}

export interface AnalyticsStudentWatch {
  student_id: string;
  name: string;
  reg_number: string;
  class_group: string;
  class_name: string;
  average: number | null;
  attendance_rate: number | null;
  missing_assessments: number;
  reasons: string[];
}

export interface TeacherAnalytics {
  teacher: { id: string; name: string };
  term: AnalyticsTerm | null;
  filters: {
    term_id: string | null;
    class_group: AnalyticsClassFilter | null;
    class_subject: AnalyticsClassSubjectFilter | null;
    class_filter_active: boolean;
    subject_filter_active: boolean;
    options: {
      terms: AnalyticsTermOption[];
      classes: (AnalyticsClassOption & { is_class_teacher: boolean })[];
      class_subjects: AnalyticsSubjectOption[];
    };
  };
  overview: {
    students: number;
    assigned_classes: number;
    assigned_subjects: number;
  };
  academics: TeacherAcademicsAnalytics;
  attendance: AnalyticsAttendance;
  curriculum: AnalyticsCurriculum;
  students_to_watch: AnalyticsStudentWatch[];
}
