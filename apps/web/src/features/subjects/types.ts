export interface Subject {
  id: number
  name: string
  teacher_id?: number | null
  full_score?: number | null
}

export interface SubjectPayload {
  name: string
  full_score?: number
}

export interface ClassSubject {
  id: number
  class_id: number
  class_name?: string | null
  subject_id: number
  subject_name?: string | null
  teacher_id?: number | null
  teacher_name?: string | null
  teacher_phone?: string | null
  teacher_status?: string | null
  is_teaching: boolean
  is_score_related: boolean
  created_at?: string | null
  updated_at?: string | null
}

export interface ClassSubjectCreatePayload {
  class_id: number
  subject_id: number
  teacher_id?: number | null
  is_teaching?: boolean
  is_score_related?: boolean
}

export interface ClassSubjectUpdatePayload {
  teacher_id?: number | null
  is_teaching?: boolean
  is_score_related?: boolean
}

export interface ExamTypeFullScore {
  id: number
  subject_id: number
  subject_name?: string | null
  exam_type: string
  full_score: number
}

export interface ExamTypeFullScorePayload {
  subject_id: number
  exam_type: string
  full_score: number
}

export interface SchoolClass {
  id: number
  name: string
  grade?: number | string | null
  created_at?: string
  student_count?: number
}

export interface Teacher {
  id: number
  teacher_name: string
  course?: string | null
  phone?: string | null
  employment_status?: string | null
  created_at?: string
  updated_at?: string
}

export interface TeacherQuery {
  employment_status?: string
  keyword?: string
}

export interface SubjectOption {
  id: number
  name: string
}
