export interface VerifyCodeResponse {
  valid: boolean
  message?: string | null
  student_name?: string | null
  class_name?: string | null
}

export interface ParentStudentInfo {
  student_id: number
  student_name: string
  student_no?: string | null
  class_id: number
  class_name?: string | null
  gender?: string | null
  parent_code?: string | null
}

export interface ParentScoreItem {
  id: number
  subject_name: string | null
  score: number | null
  exam_type: string | null
  exam_date: string | null
  semester: string | null
}

export interface ParentScoresResponse {
  total: number
  student_name?: string | null
  scores: ParentScoreItem[]
}

export interface ParentHomeworkItem {
  id: number
  title: string
  content?: string | null
  subject_name?: string | null
  due_date?: string | null
  created_at?: string | null
  creator_name?: string | null
}

export interface ParentHomeworkResponse {
  total: number
  homeworks: ParentHomeworkItem[]
}

export interface ParentNotificationItem {
  id: number
  title: string
  content?: string | null
  priority?: string | null
  is_pinned?: boolean | null
  created_at?: string | null
  creator_name?: string | null
}

export interface ParentNotificationsResponse {
  total: number
  notifications: ParentNotificationItem[]
}

export interface ParentStatsResponse {
  student_name?: string | null
  class_name?: string | null
  semester?: string | null
  total_exams: number
  average_score: number
  total_attendance_days: number
  attendance_rate: number
}

export interface ParentPageParams {
  page: number
  page_size: number
}

export interface ParentScoreListParams extends ParentPageParams {
  semester?: string
}
