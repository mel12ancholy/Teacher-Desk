export type GenderValue = 'male' | 'female'

export interface ClassItem {
  id: number
  name: string
  grade?: number
  student_count?: number
  created_at?: string
}

export interface Student {
  id: number
  name: string
  student_no: string
  gender: string
  class_id: number
  class_name?: string | null
  phone?: string | null
  parent_phone?: string | null
  address?: string | null
  teacher_id?: number | null
  parent_code?: string | null
  created_at?: string
}

export interface StudentPayload {
  name: string
  student_no: string
  gender: string
  class_id: number
  phone: string
  parent_phone: string
  address: string
}

export type StudentUpdatePayload = Partial<StudentPayload>

export interface StudentListParams {
  class_id?: number | null
  name?: string
  page: number
  page_size: number
}

export interface StudentListResponse {
  total: number
  data: Student[]
}

export interface BatchImportStudentItem {
  row?: number
  name: string
  student_no: string
  gender: string
  phone: string
  parent_phone: string
  address: string
  class_id: number
}

export interface FailedImportItem {
  row: number
  name: string
  student_no: string
  error: string
}

export interface ImportResult {
  total: number
  success: number
  failed: number
  duplicate?: number
  names?: string[]
  errors?: string[]
  failed_data?: FailedImportItem[]
}

export interface GenerateParentCodeResponse {
  student_id: number
  student_name?: string
  parent_code: string
  expires_at?: string
}

export interface BatchGenerateCodesResponse {
  generated_count: number
  students: Array<{
    student_id: number
    student_name?: string
    parent_code: string
  }>
}

export interface StudentFilterForm {
  class_id: number | null
  name: string
  student_no: string
  gender: string
  phone: string
}

export interface SavedStudentSearch {
  name: string
  filters: StudentFilterForm
  timestamp: number
}
