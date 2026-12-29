// Protocol values stored in the backend database (Teacher.employment_status).
// UI display labels are translated separately via teachers:statusEmployed / statusResigned.
export const EMPLOYMENT_STATUS = {
  EMPLOYED: '在职',
  RESIGNED: '离职',
} as const

export type EmploymentStatus = (typeof EMPLOYMENT_STATUS)[keyof typeof EMPLOYMENT_STATUS]

export interface Teacher {
  id: number
  teacher_name: string
  course?: string | null
  phone?: string | null
  employment_status: string
  created_at?: string
  updated_at?: string
}

export interface TeacherPayload {
  teacher_name: string
  course: string
  phone: string
  employment_status: string
}

export interface TeacherQueryParams {
  employment_status?: string
  keyword?: string
}

export interface SubjectOption {
  id: number
  name: string
}
