export interface ClassItem {
  id: number
  name: string
  grade?: number | null
  student_count?: number
  created_at?: string
  [key: string]: unknown
}

export interface SemesterItem {
  id: number
  name: string
  year?: number
  is_active?: boolean
  created_at?: string
  [key: string]: unknown
}

export interface RecentScoreItem {
  id?: number
  student_id?: number
  subject_id?: number
  student_name?: string | null
  subject_name?: string | null
  score?: number | null
  full_score?: number | null
  exam_type?: string | null
  [key: string]: unknown
}

export interface DashboardStats {
  total_students: number
  total_classes: number
  total_scores: number
  avg_score?: number
  attendance_rate: number
  recent_scores: RecentScoreItem[]
  class_rankings?: unknown[]
}

export interface ClassExamItem {
  key: string
  label: string
  exam_type: string
  date: string
  student_count: number
  record_count?: number
}

export interface ExamSubjectRateItem {
  subject_id: number
  subject_name: string | null
  full_score: number | null
  score_rate: number
  avg?: number
  grade_avg?: number | null
  grade_avg_entered?: number | null
}

export interface ExamRankingLiteItem {
  student_id?: number
  rank_change?: number | null
  [key: string]: unknown
}

export interface ExamReportSummaryData {
  exam: {
    key: string
    label: string
    exam_type?: string
    date?: string
  }
  prev_exam?: {
    key: string
    label: string
  } | null
  summary: {
    student_count: number
    avg: number
    pass_rate: number
    excellent_rate: number
    [key: string]: unknown
  }
  subjects: ExamSubjectRateItem[]
  rankings?: ExamRankingLiteItem[]
  critical?: {
    excellence?: unknown[]
    pass?: unknown[]
  }
}

export interface ConductSummaryItem {
  student_id: number
  student_name: string
  term_id: number
  total_score: number
}

export interface HomeworkItem {
  id: number
  title: string
  class_name?: string | null
  subject_name?: string | null
  due_date?: string | null
  due_status?: string | null
  [key: string]: unknown
}

export interface HomeworkListResponse {
  total: number
  data: HomeworkItem[]
}
