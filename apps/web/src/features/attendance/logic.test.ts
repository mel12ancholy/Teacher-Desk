import { describe, expect, it } from 'vitest'
import {
  applyRemarkToAllRows,
  applyStatusToAllRows,
  buildBatchAttendancesPayload,
  buildCalendarQueryParams,
  buildClassBatchPayload,
  buildCreateAttendancePayload,
  buildDayRows,
  buildExportListParams,
  buildListQueryParams,
  buildStatsQueryParams,
  buildUpdateAttendancePayload,
  hasDuplicateDayRecords,
  isAttendanceStatus,
  isValidIsoDateOnly,
  normalizeAttendanceListResponse,
  normalizeStudentListResponse,
  statusBadgeVariant,
  updateRowRemark,
  updateRowStatus,
  validateAttendanceForm,
} from './logic'
import type { AttendanceFilters, RosterAttendanceRow, StudentItem } from './types'

const students: StudentItem[] = [
  { id: 1, name: '张三', student_no: '001', class_id: 1, class_name: '一班' },
  { id: 2, name: '李四', student_no: '002', class_id: 1, class_name: '一班' },
  { id: 3, name: '王五', student_no: '003', class_id: 2, class_name: '二班' },
]

describe('query param builders and response normalization', () => {
  it('serializes list filters to exact backend param names, omitting empty values and clamping page >= 1', () => {
    const full: AttendanceFilters = {
      class_id: 2,
      student_id: 5,
      status: 'late',
      start_date: '2026-12-01',
      end_date: '2026-12-31',
    }
    expect(buildListQueryParams(full, 3, 20)).toEqual({
      class_id: 2,
      student_id: 5,
      status: 'late',
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      page: 3,
      page_size: 20,
    })
    expect(
      buildListQueryParams({ class_id: null, student_id: null, status: '', start_date: '', end_date: '' }, 0, 50),
    ).toEqual({ page: 1, page_size: 50 })
  })

  it('builds unpaginated-month calendar query params with month bounds and class/student/status filters', () => {
    expect(buildCalendarQueryParams('2026-02', { class_id: 3, student_id: null, status: 'absent' })).toEqual({
      start_date: '2026-02-01',
      end_date: '2026-02-28',
      class_id: 3,
      status: 'absent',
      page: 1,
      page_size: 10000,
    })
  })

  it('builds legacy export list params and stats date params', () => {
    expect(buildExportListParams(null)).toEqual({ page_size: 1000 })
    expect(buildExportListParams(7)).toEqual({ page_size: 1000, class_id: 7 })
    expect(buildStatsQueryParams('2026-12-01', '2026-12-31')).toEqual({
      start_date: '2026-12-01',
      end_date: '2026-12-31',
    })
    expect(buildStatsQueryParams('', '')).toEqual({})
    expect(buildStatsQueryParams('2026-12-01', undefined)).toEqual({ start_date: '2026-12-01' })
  })

  it('normalizes list responses and student responses from {data}/{items}/array shapes', () => {
    const a = [{ id: 1, student_id: 1, class_id: 1, date: '2026-12-01', status: 'present' }]
    expect(normalizeAttendanceListResponse({ total: 9, data: a })).toEqual({ items: a, total: 9 })
    expect(normalizeAttendanceListResponse(a)).toEqual({ items: a, total: 1 })
    expect(normalizeAttendanceListResponse({ items: a })).toEqual({ items: a, total: 1 })
    expect(normalizeAttendanceListResponse(null)).toEqual({ items: [], total: 0 })
    expect(normalizeStudentListResponse({ total: 3, data: students })).toEqual(students)
    expect(normalizeStudentListResponse(students)).toEqual(students)
    expect(normalizeStudentListResponse(undefined)).toEqual([])
  })

  it('maps attendance statuses and badge variants', () => {
    expect(isAttendanceStatus('present')).toBe(true)
    expect(isAttendanceStatus('leave')).toBe(true)
    expect(isAttendanceStatus('PRESENT')).toBe(false)
    expect(isAttendanceStatus('unknown')).toBe(false)
    expect(statusBadgeVariant('present')).toBe('success')
    expect(statusBadgeVariant('absent')).toBe('destructive')
    expect(statusBadgeVariant('late')).toBe('warning')
    expect(statusBadgeVariant('leave')).toBe('secondary')
    expect(statusBadgeVariant('other')).toBe('secondary')
  })
})

describe('single form validation and payloads', () => {
  it('validates required class, student, date and status including calendar date overflow', () => {
    expect(
      validateAttendanceForm({ student_id: 1, class_id: 1, date: '2026-12-10', status: 'present', remark: '' }),
    ).toEqual({})

    expect(
      validateAttendanceForm({ student_id: null, class_id: null, date: '', status: '', remark: '' }),
    ).toEqual({
      class_id: 'classRequired',
      student_id: 'studentRequired',
      date: 'dateRequired',
      status: 'statusRequired',
    })

    expect(
      validateAttendanceForm({ student_id: 1, class_id: 1, date: '2026-02-30', status: 'present', remark: '' }).date,
    ).toBe('dateInvalid')
    expect(
      validateAttendanceForm({ student_id: 1, class_id: 1, date: '2026-12-10', status: 'bad' as never, remark: '' }).status,
    ).toBe('statusRequired')
  })

  it('builds exact create payload and update-only payload matching backend schemas', () => {
    const form = { student_id: 5, class_id: 3, date: '2026-12-10', status: 'late' as const, remark: '堵车' }
    expect(buildCreateAttendancePayload(form)).toEqual({
      student_id: 5,
      class_id: 3,
      date: '2026-12-10',
      status: 'late',
      remark: '堵车',
    })
    expect(buildUpdateAttendancePayload(form)).toEqual({ status: 'late', remark: '堵车' })
  })
})

describe('roster initialization and batch payloads', () => {
  const existing = [
    { id: 10, student_id: 2, class_id: 1, date: '2026-12-10T00:00:00', status: 'late', remark: '迟到5分钟' },
    { id: 11, student_id: 1, class_id: 1, date: '2026-12-09T00:00:00', status: 'absent', remark: '昨天' },
  ]

  it('builds class roster rows initialized from existing day records or default status', () => {
    const rows = buildDayRows(students, existing, '2026-12-10', 1)
    expect(rows).toEqual([
      { student_id: 1, name: '张三', student_no: '001', status: 'present', remark: '', hasRecord: false },
      { student_id: 2, name: '李四', student_no: '002', status: 'late', remark: '迟到5分钟', hasRecord: true },
    ])
    const rowsAbsentDefault = buildDayRows(students, existing, '2026-12-10', 1, 'absent')
    expect(rowsAbsentDefault[0].status).toBe('absent')
    expect(rowsAbsentDefault[1].status).toBe('late')
    expect(buildDayRows(students, existing, '2026-12-10', null)).toEqual([])
  })

  it('updates single row status/remark and applies default status to all rows immutably', () => {
    const base = buildDayRows(students, existing, '2026-12-10', 1)
    const changed = updateRowStatus(base, 1, 'leave')
    expect(changed.find((r) => r.student_id === 1)?.status).toBe('leave')
    expect(changed.find((r) => r.student_id === 2)?.status).toBe('late')
    expect(base.find((r) => r.student_id === 1)?.status).toBe('present')

    const remarked = updateRowRemark(base, 2, '病假')
    expect(remarked.find((r) => r.student_id === 2)?.remark).toBe('病假')
    expect(base.find((r) => r.student_id === 2)?.remark).toBe('迟到5分钟')

    const allLeave = applyStatusToAllRows(base, 'leave')
    expect(allLeave.every((r) => r.status === 'leave')).toBe(true)
    expect(base.some((r: RosterAttendanceRow) => r.status === 'leave')).toBe(false)
  })

  it('builds exact /attendance/batch body with only backend item fields and exact /class-batch body', () => {
    const rows = buildDayRows(students, existing, '2026-12-10', 1)
    const payload = buildBatchAttendancesPayload(rows, 1, '2026-12-10')
    expect(payload).toEqual({
      attendances: [
        { student_no: '001', class_id: 1, date: '2026-12-10', status: 'present', remark: '' },
        { student_no: '002', class_id: 1, date: '2026-12-10', status: 'late', remark: '迟到5分钟' },
      ],
    })
    for (const item of payload.attendances) {
      expect(Object.keys(item)).toEqual(['student_no', 'class_id', 'date', 'status', 'remark'])
    }
    expect(buildClassBatchPayload(1, '2026-12-10', 'absent', '备注')).toEqual({
      class_id: 1,
      date: '2026-12-10',
      status: 'absent',
      remark: '备注',
    })
  })

  it('keeps one deterministic row per student for duplicate day records and detects duplicates', () => {
    const dup = [
      { id: 10, student_id: 2, class_id: 1, date: '2026-12-10T09:30:00', status: 'late', remark: '09:30 迟到' },
      { id: 11, student_id: 2, class_id: 1, date: '2026-12-10T00:00:00', status: 'absent', remark: '午夜记录' },
    ]
    const rows = buildDayRows(students, dup, '2026-12-10', 1)
    expect(rows).toHaveLength(2)
    expect(rows.filter((r) => r.student_id === 2)).toHaveLength(1)
    expect(rows[1]).toEqual({
      student_id: 2,
      name: '李四',
      student_no: '002',
      status: 'late',
      remark: '09:30 迟到',
      hasRecord: true,
    })
    expect(hasDuplicateDayRecords(dup, '2026-12-10', 1)).toBe(true)
    expect(hasDuplicateDayRecords(dup, '2026-12-10', 2)).toBe(false)
    expect(hasDuplicateDayRecords(existing, '2026-12-10', 1)).toBe(false)
  })

  it('applies uniform remark to all rows immutably and validates calendar-only date strings', () => {
    const base = buildDayRows(students, existing, '2026-12-10', 1)
    const next = applyRemarkToAllRows(base, '流感停课')
    expect(next.map((r) => r.remark)).toEqual(['流感停课', '流感停课'])
    expect(base[0].remark).toBe('')

    expect(isValidIsoDateOnly('2026-12-10')).toBe(true)
    expect(isValidIsoDateOnly('2026-02-29')).toBe(false)
    expect(isValidIsoDateOnly('2024-02-29')).toBe(true)
    expect(isValidIsoDateOnly('2026-12-10T10:00:00')).toBe(false)
    expect(isValidIsoDateOnly('')).toBe(false)
  })
})
