import type { AttendanceRecord, AttendanceStats, CalendarDayCell, DayStatusSummary } from './types'

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function getDaysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return 0
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

export function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function formatYearMonth(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`
}

export function isValidMonth(month: string): boolean {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false
  return true
}

export function getMonthRange(month: string): { start_date: string; end_date: string } {
  if (!isValidMonth(month)) return { start_date: '', end_date: '' }
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return {
    start_date: `${month}-01`,
    end_date: `${month}-${pad2(getDaysInMonth(year, m))}`,
  }
}

export function shiftMonth(month: string, delta: number): string {
  if (!isValidMonth(month)) return ''
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const total = year * 12 + (m - 1) + Math.trunc(delta)
  const nextYear = Math.floor(total / 12)
  const nextMonth = (((total % 12) + 12) % 12) + 1
  return `${String(nextYear).padStart(4, '0')}-${pad2(nextMonth)}`
}

export function getMonthLeadingBlanks(month: string): number {
  if (!isValidMonth(month)) return 0
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  // Monday-first grid: JS getDay() is Sunday=0..Saturday=6.
  return (new Date(year, m - 1, 1).getDay() + 6) % 7
}

export function getCalendarMonthDays(month: string): CalendarDayCell[] {
  if (!isValidMonth(month)) return []
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const count = getDaysInMonth(year, m)
  const days: CalendarDayCell[] = []
  for (let day = 1; day <= count; day += 1) {
    days.push({
      date: `${month}-${pad2(day)}`,
      day,
      weekday: new Date(year, m - 1, day).getDay(),
    })
  }
  return days
}

export function extractDateKey(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = String(value).trim()
  if (!text) return ''
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[T\s])/.exec(text)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const daysInMonth = getDaysInMonth(year, month)
  if (daysInMonth === 0 || day < 1 || day > daysInMonth) return ''
  return `${match[1]}-${pad2(month)}-${pad2(day)}`
}

export function summarizeDayAttendances(
  records: AttendanceRecord[],
  dateKey: string,
  classId?: number | null,
): DayStatusSummary | null {
  const matched = (records ?? []).filter(
    (record) =>
      extractDateKey(record.date) === dateKey &&
      (classId === undefined || classId === null || record.class_id === classId),
  )
  if (matched.length === 0) return null
  const summary: DayStatusSummary = { present: 0, absent: 0, late: 0, leave: 0, total: matched.length }
  for (const record of matched) {
    if (record.status === 'present') summary.present += 1
    else if (record.status === 'absent') summary.absent += 1
    else if (record.status === 'late') summary.late += 1
    else if (record.status === 'leave') summary.leave += 1
  }
  return summary
}

export function computeAttendanceStats(records: AttendanceRecord[]): AttendanceStats {
  const stats: AttendanceStats = {
    total: records?.length ?? 0,
    present: 0,
    absent: 0,
    late: 0,
    leave: 0,
    attendance_rate: 0,
  }
  for (const record of records ?? []) {
    if (record.status === 'present') stats.present += 1
    else if (record.status === 'absent') stats.absent += 1
    else if (record.status === 'late') stats.late += 1
    else if (record.status === 'leave') stats.leave += 1
  }
  // Same numerator/denominator as backend: present / total * 100, 2 decimals.
  stats.attendance_rate = stats.total > 0 ? Number(((stats.present / stats.total) * 100).toFixed(2)) : 0
  return stats
}
