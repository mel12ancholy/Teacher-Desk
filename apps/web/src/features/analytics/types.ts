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

export interface StudentItem {
  id: number
  name: string
  class_id: number
  class_name?: string | null
  student_no?: string | null
  [key: string]: unknown
}

export interface StudentListResponse {
  total: number
  data: StudentItem[]
  page?: number
  page_size?: number
}

export interface SubjectItem {
  id: number
  name: string
  full_score?: number | null
  teacher_id?: number | null
  [key: string]: unknown
}

export interface ExamTypeFullScoreItem {
  id: number
  subject_id: number
  exam_type: string
  full_score: number
  [key: string]: unknown
}

export interface ClassExamItem {
  key: string
  label: string
  exam_type: string
  date: string
  student_count: number
  record_count?: number
}

export interface ExamSessionRef {
  key: string
  label: string
  exam_type?: string
  date?: string
}

export interface ExamSummaryMetrics {
  student_count: number
  record_count?: number
  avg: number
  median: number
  max: number
  min: number
  std_dev: number
  excellent_rate: number
  pass_rate: number
  low_rate: number
}

export interface ExamSubjectMetric {
  subject_id: number
  subject_name: string | null
  full_score: number | null
  avg: number
  score_rate: number
  max: number
  min: number
  std_dev: number
  excellent_rate: number
  pass_rate: number
  low_rate: number
  grade_avg: number | null
  grade_avg_entered: number | null
}

export interface ExamSegmentBucket {
  label: string
  count: number
}

export interface ExamRankingItem {
  student_id: number
  student_name: string
  total_score: number
  norm_total: number
  avg_score?: number
  norm_avg?: number
  subject_scores?: Record<string, number | null> | null
  rank: number
  prev_rank?: number | null
  rank_change?: number | null
}

export interface CriticalStudentItem {
  student_id: number
  student_name: string
  avg_score: number
  gap: number
}

export interface ExamBalancePayload {
  subjects?: string[]
  class_avg?: number[]
  grade_avg?: number[]
}

export interface ExamReportData {
  exam: ExamSessionRef
  prev_exam: ExamSessionRef | null
  summary: ExamSummaryMetrics
  subjects: ExamSubjectMetric[]
  segments: ExamSegmentBucket[]
  rankings: ExamRankingItem[]
  critical: {
    excellence: CriticalStudentItem[]
    pass: CriticalStudentItem[]
  }
  balance?: ExamBalancePayload
}

export interface ExamFullScoreMutationResponse {
  message?: string
  full_score: number
}

export interface StudentAnalysisSummary {
  total_exams: number
  max_score: number
  max_score_subject: string
  min_score: number
  min_score_subject: string
  average_score?: number
}

export interface StudentAnalysisExamItem {
  key: string
  label: string
  exam_type?: string
  date?: string
}

export interface StudentExamDetail {
  key: string
  label: string
  subject_scores?: Record<string, number | null> | null
  total_score: number
}

export interface StudentRankTrendItem {
  key: string
  label: string
  total_score: number
  rank: number
  class_student_count: number
}

export interface StudentSubjectAnalysisItem {
  subject_id: number
  subject_name: string
  full_score: number
  avg_score: number
  score_rate: number
  max_score: number
  min_score?: number
  exam_count?: number
}

export interface StudentWeakSubjectItem {
  subject_id: number
  subject_name: string
  avg_score: number
  score_rate: number
  gap: number
}

export interface StudentAnalysisData {
  student?: {
    id?: number
    name?: string
    class_name?: string
    [key: string]: unknown
  } | null
  summary?: StudentAnalysisSummary
  exams?: StudentAnalysisExamItem[]
  exam_details?: StudentExamDetail[]
  rank_trend?: StudentRankTrendItem[]
  subject_analysis?: StudentSubjectAnalysisItem[]
  weak_subjects?: StudentWeakSubjectItem[]
  error?: string
}

export interface SubjectTrendData {
  exams: Array<{ key: string; label: string }>
  students: Array<{ student_id: number; student_name: string; scores: Array<number | null> }>
}

export interface GradeAverageItem {
  id: number
  subject_id: number
  avg_score: number
}

export interface GradeAverageQuery {
  semester: string
  exam_type: string
  exam_date: string
}

export interface GradeAverageSaveBody extends GradeAverageQuery {
  items: Array<{ subject_id: number; avg_score: number }>
}
