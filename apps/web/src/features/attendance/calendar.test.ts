import { describe, expect, it } from 'vitest'
import {
  computeAttendanceStats,
  extractDateKey,
  formatLocalDate,
  formatYearMonth,
  getCalendarMonthDays,
  getDaysInMonth,
  getMonthLeadingBlanks,
  getMonthRange,
  isValidMonth,
  shiftMonth,
  summarizeDayAttendances,
} from './calendar'
import type { AttendanceRecord } from './types'

function rec(id: number, date: string, status: string, classId = 1): AttendanceRecord {
  return { id, student_id: id, class_id: classId, date, status }
}

describe('calendar month and day-count helpers', () => {
  it('computes exact days per month including leap and non-leap Februaries and century rules', () => {
    expect(getDaysInMonth(2026, 1)).toBe(31)
    expect(getDaysInMonth(2026, 4)).toBe(30)
    expect(getDaysInMonth(2026, 2)).toBe(28)
    expect(getDaysInMonth(2024, 2)).toBe(29)
    expect(getDaysInMonth(2000, 2)).toBe(29)
    expect(getDaysInMonth(1900, 2)).toBe(28)
    expect(getDaysInMonth(2026, 12)).toBe(31)
    expect(getDaysInMonth(2026, 0)).toBe(0)
    expect(getDaysInMonth(2026, 13)).toBe(0)
  })

  it('formats local dates without UTC timezone shift', () => {
    expect(formatLocalDate(new Date(2026, 11, 5))).toBe('2026-12-05')
    expect(formatYearMonth(new Date(2026, 0, 15))).toBe('2026-01')
  })

  it('validates YYYY-MM strings and computes month start/end range', () => {
    expect(isValidMonth('2024-02')).toBe(true)
    expect(isValidMonth('2024-13')).toBe(false)
    expect(isValidMonth('2024-00')).toBe(false)
    expect(isValidMonth('2024-2')).toBe(false)
    expect(isValidMonth('')).toBe(false)
    expect(getMonthRange('2024-02')).toEqual({ start_date: '2024-02-01', end_date: '2024-02-29' })
    expect(getMonthRange('2026-02')).toEqual({ start_date: '2026-02-01', end_date: '2026-02-28' })
    expect(getMonthRange('2026-13')).toEqual({ start_date: '', end_date: '' })
  })

  it('shifts months across year boundaries in both directions', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-03', -2)).toBe('2026-01')
  })

  it('builds exact month day cells with day numbers and Monday-start leading blanks', () => {
    const febLeap = getCalendarMonthDays('2024-02')
    expect(febLeap).toHaveLength(29)
    expect(febLeap[0]).toEqual({ date: '2024-02-01', day: 1, weekday: 4 })
    expect(febLeap[28].date).toBe('2024-02-29')

    expect(getCalendarMonthDays('2026-02')).toHaveLength(28)
    expect(getCalendarMonthDays('2026-04')).toHaveLength(30)
    expect(getCalendarMonthDays('2026-12')).toHaveLength(31)
    expect(getCalendarMonthDays('2026-13')).toEqual([])

    // 2026-12-01 is Tuesday (getDay()=2) -> 1 leading blank in a Monday-first grid.
    expect(getMonthLeadingBlanks('2026-12')).toBe(1)
    // 2026-03-01 is Sunday (getDay()=0) -> 6 leading blanks.
    expect(getMonthLeadingBlanks('2026-03')).toBe(6)
  })
})

describe('attendance date keys and summaries', () => {
  it('extracts YYYY-MM-DD from backend ISO datetime strings without timezone day-shift', () => {
    expect(extractDateKey('2026-12-01T00:00:00')).toBe('2026-12-01')
    expect(extractDateKey('2026-12-01 08:30:00')).toBe('2026-12-01')
    expect(extractDateKey('2026-12-01')).toBe('2026-12-01')
    expect(extractDateKey('2026/12/3')).toBe('2026-12-03')
    expect(extractDateKey('2026-02-30')).toBe('')
    expect(extractDateKey(null)).toBe('')
    expect(extractDateKey('')).toBe('')
  })

  it('summarizes status counts for a day and optional class filter, null when empty', () => {
    const records = [
      rec(1, '2026-12-10T00:00:00', 'present'),
      rec(2, '2026-12-10T00:00:00', 'absent'),
      rec(3, '2026-12-10T00:00:00', 'late'),
      rec(4, '2026-12-10T00:00:00', 'leave'),
      rec(5, '2026-12-10T00:00:00', 'present', 2),
      rec(6, '2026-12-11T00:00:00', 'absent'),
    ]
    expect(summarizeDayAttendances(records, '2026-12-10')).toEqual({
      present: 2,
      absent: 1,
      late: 1,
      leave: 1,
      total: 5,
    })
    expect(summarizeDayAttendances(records, '2026-12-10', 1)).toEqual({
      present: 1,
      absent: 1,
      late: 1,
      leave: 1,
      total: 4,
    })
    expect(summarizeDayAttendances(records, '2026-12-12')).toBeNull()
    expect(summarizeDayAttendances([], '2026-12-10')).toBeNull()
  })

  it('computes monthly stats with backend attendance_rate = present/total*100 rounded to 2 decimals', () => {
    const records = [
      rec(1, '2026-12-01', 'present'),
      rec(2, '2026-12-02', 'late'),
      rec(3, '2026-12-03', 'absent'),
    ]
    expect(computeAttendanceStats(records)).toEqual({
      total: 3,
      present: 1,
      absent: 1,
      late: 1,
      leave: 0,
      attendance_rate: 33.33,
    })
    expect(computeAttendanceStats([])).toEqual({
      total: 0,
      present: 0,
      absent: 0,
      late: 0,
      leave: 0,
      attendance_rate: 0,
    })
  })
})
