export interface ClassItem {
  id: number
  name: string
  grade?: number | null
}

export interface SubjectOption {
  id: number
  name: string
  full_score?: number | null
}

export interface ClassSubjectItem {
  id?: number
  class_id: number
  subject_id: number
  subject_name?: string | null
  is_teaching?: boolean
  is_score_related?: boolean
}

export interface ExamTypeFullScoreItem {
  id?: number
  subject_id: number
  subject_name?: string | null
  exam_type: string
  full_score: number
}

export interface SemesterItem {
  id: number
  name: string
  year?: number | null
}

export interface StudentItem {
  id: number
  name: string
  student_no: string
  class_id: number
  class_name?: string | null
}

export interface StudentListResponse {
  total: number
  data: StudentItem[]
}

export interface ScoreRecord {
  id: number
  student_id: number
  subject_id: number
  class_id: number
  score: number
  exam_type: string
  exam_date?: string | null
  semester: string
  created_at?: string | null
  student_name?: string | null
  subject_name?: string | null
  class_name?: string | null
  full_score?: number | null
}

export interface ScoreListResponse {
  total: number
  data: ScoreRecord[]
}

export interface ScoreListParams {
  class_id?: number
  subject_id?: number
  student_id?: number
  semester?: string
  exam_type?: string
  page: number
  page_size: number
}

export interface ScoreFormValues {
  student_id: number | null
  subject_id: number | null
  class_id: number | null
  score: number | null
  exam_type: string
  exam_date: string
  semester: string
}

export interface ScoreCreatePayload {
  student_id: number
  subject_id: number
  class_id: number
  score: number
  exam_type: string
  exam_date: string | null
  semester: string
}

export interface ScoreUpdatePayload {
  subject_id?: number
  score?: number
  exam_type?: string
  exam_date?: string | null
  semester?: string
}

export interface BatchImportScoreItem {
  student_no: string
  class_id: number
  subject_id: number
  score: number
  exam_type: string
  exam_date: string | null
  semester: string
}

export interface BatchImportRequest {
  scores: BatchImportScoreItem[]
}

export interface BatchImportResponse {
  success: number
  failed: number
  errors: string[]
}

export interface BatchCountParams {
  class_id: number
  semester?: string
  subject_id?: number
  exam_type?: string
  exam_date?: string
}

export interface BatchCountResponse {
  count: number
}

export interface MessageResponse {
  message: string
  deleted?: number
}

export interface GradeAverageEntry {
  id?: number
  subject_id: number
  avg_score: number
}

export interface GradeAverageSaveItem {
  subject_id: number
  avg_score: number
}

export interface GradeAverageSaveRequest {
  semester: string
  exam_type: string
  exam_date: string
  items: GradeAverageSaveItem[]
}

export interface GradeAverageSaveResponse {
  message: string
  saved?: number
}

export interface StudentScoreItem {
  id: number
  subject_id: number
  subject_name?: string | null
  score: number
  exam_type: string
  semester: string
}

export interface ExamFullScoreUpsertParams {
  class_id: number
  subject_id: number
  exam_type: string
  exam_date: string
  full_score: number
}

export interface ExamFullScoreClearParams {
  class_id: number
  subject_id: number
  exam_type: string
  exam_date: string
}

export interface ExamFullScoreMutationResponse {
  message: string
  full_score: number
}
