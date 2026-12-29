export interface ClassItem {
  id: number
  name: string
  grade?: number
  student_count?: number
  created_at?: string
}

export interface SemesterItem {
  id: number
  name: string
  year?: number
  is_active?: boolean
  created_at?: string
}

export interface StudentItem {
  id: number
  name: string
  class_id?: number
  student_no?: string
  [key: string]: unknown
}

export interface StudentListResponse {
  total: number
  data: StudentItem[]
}

export type ConductSortBy = 'name' | 'score'
export type ConductOrder = 'asc' | 'desc'

export interface ConductSummaryItem {
  student_id: number
  student_name: string
  term_id: number
  total_score: number
}

export interface ConductDetail {
  id: number
  student_id: number
  student_name: string
  term_id: number
  score: number
  remark: string | null
  record_time: string
  created_at: string
  updated_at: string
}

export interface ConductSummaryQuery {
  term_id: number
  class_id?: number | null
  sort_by?: ConductSortBy
  order?: ConductOrder
}

export interface ConductDetailsQuery {
  term_id: number
  class_id?: number | null
  student_id?: number | null
  order?: ConductOrder
}

export interface ConductDetailCreateRequest {
  student_id: number
  term_id: number
  score: number
  remark?: string | null
  record_time?: string
}

export interface ConductDetailUpdateRequest {
  score?: number
  remark?: string | null
  record_time?: string
}

export interface DeleteConductDetailResponse {
  message: string
}
