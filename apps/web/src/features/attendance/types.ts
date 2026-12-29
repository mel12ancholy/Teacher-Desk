export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'leave'] as const

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]

export interface ClassItem {
  id: number
  name: string
  grade?: number | null
  student_count?: number
}

export interface StudentItem {
  id: number
  name: string
  student_no: string
  class_id: number
  class_name?: string | null
}

export interface AttendanceRecord {
  id: number
  student_id: number
  class_id: number
  date: string | null
  status: AttendanceStatus | string
  remark?: string | null
  created_at?: string | null
  student_name?: string | null
  class_name?: string | null
}

export interface AttendanceListParams {
  class_id?: number
  student_id?: number
  start_date?: string
  end_date?: string
  status?: string
  page?: number
  page_size: number
}

export interface AttendanceListResponse {
  total: number
  data: AttendanceRecord[]
  items?: AttendanceRecord[]
}

export interface StudentListResponse {
  total: number
  data: StudentItem[]
}

export interface AttendanceCreatePayload {
  student_id: number
  class_id: number
  date: string
  status: AttendanceStatus
  remark?: string
}

export interface AttendanceUpdatePayload {
  status?: AttendanceStatus
  remark?: string
}

export interface BatchAttendanceItem {
  student_no: string
  class_id: number
  date: string
  status: AttendanceStatus
  remark: string
}

export interface BatchAttendanceBody {
  attendances: BatchAttendanceItem[]
}

export interface BatchAttendanceResult {
  success: number
  failed: number
  errors: string[]
  message?: string
}

export interface ClassBatchPayload {
  class_id: number
  date: string
  status: AttendanceStatus
  remark?: string
}

export interface AttendanceStats {
  total: number
  present: number
  absent: number
  late: number
  leave: number
  attendance_rate: number
}

export interface StatsQueryParams {
  start_date?: string
  end_date?: string
}

export type AttendanceViewMode = 'calendar' | 'list'

export interface AttendanceFilters {
  class_id: number | null
  student_id: number | null
  status: AttendanceStatus | ''
  start_date: string
  end_date: string
}

export interface DayStatusSummary {
  present: number
  absent: number
  late: number
  leave: number
  total: number
}

export interface CalendarDayCell {
  date: string
  day: number
  weekday: number
}

export interface AttendanceFormValues {
  student_id: number | null
  class_id: number | null
  date: string
  status: AttendanceStatus | ''
  remark: string
}

export type AttendanceFormFieldError =
  | 'classRequired'
  | 'studentRequired'
  | 'dateRequired'
  | 'dateInvalid'
  | 'statusRequired'

export interface AttendanceFormErrors {
  class_id?: AttendanceFormFieldError
  student_id?: AttendanceFormFieldError
  date?: AttendanceFormFieldError
  status?: AttendanceFormFieldError
}

export interface RosterAttendanceRow {
  student_id: number
  name: string
  student_no: string
  status: AttendanceStatus
  remark: string
  hasRecord: boolean
}

export interface AbnormalStudentStat {
  student_id: number | null
  student_name: string
  absent_count: number
  late_count: number
  leave_count: number
  present_count: number
  total: number
}

export interface AttendanceAnalysisSummary {
  attendanceRate: string
  abnormalCount: number
  consecutiveAbsent: number
  abnormalStudents: AbnormalStudentStat[]
}
