export interface Semester {
  id: number
  name: string
  year: number
  is_active: boolean
  created_at?: string
}

export interface SemesterPayload {
  name: string
  year: number
}

export interface SemesterInitResponse {
  message: string
  count: number
  semesters: Semester[]
}
