import { extractDateKey, getMonthRange } from './calendar'
import {
  ATTENDANCE_STATUSES,
  type AttendanceCreatePayload,
  type AttendanceFilters,
  type AttendanceFormErrors,
  type AttendanceFormValues,
  type AttendanceListParams,
  type AttendanceRecord,
  type AttendanceStatus,
  type AttendanceUpdatePayload,
  type BatchAttendanceBody,
  type ClassBatchPayload,
  type RosterAttendanceRow,
  type StatsQueryParams,
  type StudentItem,
} from './types'

export function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return typeof value === 'string' && (ATTENDANCE_STATUSES as readonly string[]).includes(value)
}

export function normalizeAttendanceListResponse(raw: unknown): {
  items: AttendanceRecord[]
  total: number
} {
  if (Array.isArray(raw)) {
    return { items: raw as AttendanceRecord[], total: raw.length }
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as { data?: unknown; items?: unknown; total?: unknown }
    const items = Array.isArray(obj.data)
      ? (obj.data as AttendanceRecord[])
      : Array.isArray(obj.items)
        ? (obj.items as AttendanceRecord[])
        : []
    const total = typeof obj.total === 'number' && Number.isFinite(obj.total) ? obj.total : items.length
    return { items, total }
  }
  return { items: [], total: 0 }
}

export function normalizeStudentListResponse(raw: unknown): StudentItem[] {
  if (Array.isArray(raw)) return raw as StudentItem[]
  if (raw && typeof raw === 'object') {
    const obj = raw as { data?: unknown; items?: unknown }
    if (Array.isArray(obj.data)) return obj.data as StudentItem[]
    if (Array.isArray(obj.items)) return obj.items as StudentItem[]
  }
  return []
}

export function buildListQueryParams(
  filters: AttendanceFilters,
  page: number,
  pageSize: number,
): AttendanceListParams {
  const params: AttendanceListParams = { page: 1, page_size: pageSize }
  if (filters.class_id !== null && filters.class_id !== undefined) params.class_id = filters.class_id
  if (filters.student_id !== null && filters.student_id !== undefined) {
    params.student_id = filters.student_id
  }
  if (filters.status) params.status = filters.status
  if (filters.start_date) params.start_date = filters.start_date
  if (filters.end_date) params.end_date = filters.end_date
  params.page = Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1
  params.page_size = pageSize
  return params
}

export function buildCalendarQueryParams(
  month: string,
  filters: Pick<AttendanceFilters, 'class_id' | 'student_id' | 'status'>,
): AttendanceListParams {
  const { start_date, end_date } = getMonthRange(month)
  const params: AttendanceListParams = { start_date, end_date, page: 1, page_size: 10000 }
  if (filters.class_id !== null && filters.class_id !== undefined) params.class_id = filters.class_id
  if (filters.student_id !== null && filters.student_id !== undefined) {
    params.student_id = filters.student_id
  }
  if (filters.status) params.status = filters.status
  return params
}

export function buildExportListParams(classId: number | null): {
  page_size: number
  class_id?: number
} {
  return classId !== null && classId !== undefined
    ? { page_size: 1000, class_id: classId }
    : { page_size: 1000 }
}

export function buildStatsQueryParams(startDate?: string, endDate?: string): StatsQueryParams {
  const params: StatsQueryParams = {}
  if (startDate) params.start_date = startDate
  if (endDate) params.end_date = endDate
  return params
}

export function statusBadgeVariant(
  status: string,
): 'success' | 'destructive' | 'warning' | 'secondary' {
  switch (status) {
    case 'present':
      return 'success'
    case 'absent':
      return 'destructive'
    case 'late':
      return 'warning'
    default:
      return 'secondary'
  }
}

export function isValidIsoDateOnly(value: string): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && extractDateKey(value) === value
}

export function validateAttendanceForm(form: AttendanceFormValues): AttendanceFormErrors {
  const errors: AttendanceFormErrors = {}
  if (form.class_id === null || form.class_id === undefined) errors.class_id = 'classRequired'
  if (form.student_id === null || form.student_id === undefined) {
    errors.student_id = 'studentRequired'
  }
  if (!form.date) {
    errors.date = 'dateRequired'
  } else if (!isValidIsoDateOnly(form.date)) {
    errors.date = 'dateInvalid'
  }
  if (!isAttendanceStatus(form.status)) errors.status = 'statusRequired'
  return errors
}

export function buildCreateAttendancePayload(form: AttendanceFormValues): AttendanceCreatePayload {
  return {
    student_id: form.student_id ?? 0,
    class_id: form.class_id ?? 0,
    date: form.date,
    status: isAttendanceStatus(form.status) ? form.status : 'present',
    remark: form.remark,
  }
}

export function buildUpdateAttendancePayload(form: AttendanceFormValues): AttendanceUpdatePayload {
  return {
    status: isAttendanceStatus(form.status) ? form.status : 'present',
    remark: form.remark,
  }
}

export function buildDayRows(
  students: StudentItem[],
  attendances: AttendanceRecord[],
  date: string,
  classId: number | null,
  defaultStatus: AttendanceStatus = 'present',
): RosterAttendanceRow[] {
  if (classId === null || classId === undefined) return []
  const byStudent = new Map<number, AttendanceRecord>()
  for (const record of attendances ?? []) {
    if (record.class_id !== classId || extractDateKey(record.date) !== date) continue
    if (!byStudent.has(record.student_id)) byStudent.set(record.student_id, record)
  }
  return (students ?? [])
    .filter((student) => student.class_id === classId)
    .map((student) => {
      const existing = byStudent.get(student.id)
      return {
        student_id: student.id,
        name: student.name,
        student_no: String(student.student_no ?? ''),
        status: existing && isAttendanceStatus(existing.status) ? existing.status : defaultStatus,
        remark: existing?.remark ?? '',
        hasRecord: Boolean(existing),
      }
    })
}

export function updateRowStatus(
  rows: RosterAttendanceRow[],
  studentId: number,
  status: AttendanceStatus,
): RosterAttendanceRow[] {
  return rows.map((row) => (row.student_id === studentId ? { ...row, status } : row))
}

export function updateRowRemark(
  rows: RosterAttendanceRow[],
  studentId: number,
  remark: string,
): RosterAttendanceRow[] {
  return rows.map((row) => (row.student_id === studentId ? { ...row, remark } : row))
}

export function applyStatusToAllRows(
  rows: RosterAttendanceRow[],
  status: AttendanceStatus,
): RosterAttendanceRow[] {
  return rows.map((row) => ({ ...row, status }))
}

export function applyRemarkToAllRows(
  rows: RosterAttendanceRow[],
  remark: string,
): RosterAttendanceRow[] {
  return rows.map((row) => ({ ...row, remark }))
}

export function hasDuplicateDayRecords(
  records: AttendanceRecord[],
  date: string,
  classId: number | null,
): boolean {
  if (classId === null || classId === undefined || !date) return false
  const seen = new Set<number>()
  for (const record of records ?? []) {
    if (record.class_id !== classId || extractDateKey(record.date) !== date) continue
    if (seen.has(record.student_id)) return true
    seen.add(record.student_id)
  }
  return false
}

export function buildBatchAttendancesPayload(
  rows: RosterAttendanceRow[],
  classId: number,
  date: string,
): BatchAttendanceBody {
  return {
    attendances: rows.map((row) => ({
      student_no: row.student_no,
      class_id: classId,
      date,
      status: row.status,
      remark: row.remark || '',
    })),
  }
}

export function buildClassBatchPayload(
  classId: number,
  date: string,
  status: AttendanceStatus,
  remark = '',
): ClassBatchPayload {
  return { class_id: classId, date, status, remark }
}
