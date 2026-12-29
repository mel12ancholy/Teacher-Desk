export interface ClassItem {
  id: number
  name: string
  grade: number
  student_count?: number
  created_at?: string
}

export interface ClassPayload {
  name: string
  grade: number
}
