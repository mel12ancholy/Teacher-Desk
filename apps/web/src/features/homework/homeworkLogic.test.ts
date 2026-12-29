import { describe, expect, it } from 'vitest'
import {
  DUE_STATUS_META,
  computeDueStatus,
  computeRemainingTime,
  getDueStatusMeta,
  getRemainingTimeMessage,
  isStaffUser,
  toDateTimeLocalInput,
  toLocalIsoDateTime,
  validateHomeworkForm,
} from './homeworkLogic'

const NOW = new Date('2026-12-29T12:00:00')
const NOW_MS = NOW.getTime()
const HOUR = 3600 * 1000

describe('homeworkLogic due_status and remaining time', () => {
  it('maps all 5 backend due_status values to distinct label keys and badge variants', () => {
    const expected = {
      archived: 'dueStatusArchived',
      overdue: 'dueStatusOverdue',
      due_soon: 'dueStatusDueSoon',
      ongoing: 'dueStatusOngoing',
      no_due: 'dueStatusNoDue',
    } as const
    const variants = new Set<string>()
    for (const [status, labelKey] of Object.entries(expected)) {
      const meta = getDueStatusMeta(status)
      expect(meta.labelKey).toBe(labelKey)
      variants.add(meta.variant)
    }
    expect(Object.keys(DUE_STATUS_META).sort()).toEqual(
      ['archived', 'due_soon', 'no_due', 'ongoing', 'overdue'].sort(),
    )
    expect(variants.size).toBe(5)
  })

  it('falls back safely for unknown, null, undefined or prototype-key due_status without bare keys', () => {
    for (const value of ['mystery', '', 'toString', '__proto__', null, undefined]) {
      const meta = getDueStatusMeta(value)
      expect(meta.labelKey).toBeNull()
      expect(meta.variant).toBe('secondary')
    }
  })

  it('computes client mirror of backend due_status with archived and 24h thresholds', () => {
    expect(computeDueStatus({ is_archived: true, due_date: new Date(NOW_MS + HOUR).toISOString() }, NOW)).toBe('archived')
    expect(computeDueStatus({ is_archived: true, due_date: null }, NOW)).toBe('archived')
    expect(computeDueStatus({ is_archived: false, due_date: null }, NOW)).toBe('no_due')
    expect(computeDueStatus({ is_archived: false, due_date: 'not-a-date' }, NOW)).toBe('no_due')
    expect(computeDueStatus({ is_archived: false, due_date: new Date(NOW_MS - 1).toISOString() }, NOW)).toBe('overdue')
    expect(computeDueStatus({ is_archived: false, due_date: new Date(NOW_MS).toISOString() }, NOW)).toBe('due_soon')
    expect(computeDueStatus({ is_archived: false, due_date: new Date(NOW_MS + 24 * HOUR).toISOString() }, NOW)).toBe('due_soon')
    expect(computeDueStatus({ is_archived: false, due_date: new Date(NOW_MS + 24 * HOUR + 1).toISOString() }, NOW)).toBe('ongoing')
  })

  it('computes legacy remainingText boundaries (archived priority, no due, overdue, 24h/48h)', () => {
    expect(computeRemainingTime({ is_archived: true, due_date: new Date(NOW_MS - HOUR).toISOString() }, NOW)).toEqual({ kind: 'none' })
    expect(computeRemainingTime({ is_archived: false, due_date: null }, NOW)).toEqual({ kind: 'none' })
    expect(computeRemainingTime({ is_archived: false, due_date: 'bad-date' }, NOW)).toEqual({ kind: 'none' })
    expect(computeRemainingTime({ is_archived: false, due_date: new Date(NOW_MS - 1).toISOString() }, NOW)).toEqual({ kind: 'overdue' })
    expect(computeRemainingTime({ is_archived: false, due_date: new Date(NOW_MS).toISOString() }, NOW)).toEqual({ kind: 'hours', hours: 0 })
    expect(computeRemainingTime({ is_archived: false, due_date: new Date(NOW_MS + HOUR).toISOString() }, NOW)).toEqual({ kind: 'hours', hours: 1 })
    expect(computeRemainingTime({ is_archived: false, due_date: new Date(NOW_MS + 24 * HOUR - 1).toISOString() }, NOW)).toEqual({ kind: 'hours', hours: 23 })
    expect(computeRemainingTime({ is_archived: false, due_date: new Date(NOW_MS + 24 * HOUR).toISOString() }, NOW)).toEqual({ kind: 'days', days: 1 })
    expect(computeRemainingTime({ is_archived: false, due_date: new Date(NOW_MS + 48 * HOUR - 1).toISOString() }, NOW)).toEqual({ kind: 'days', days: 1 })
    expect(computeRemainingTime({ is_archived: false, due_date: new Date(NOW_MS + 48 * HOUR).toISOString() }, NOW)).toEqual({ kind: 'days', days: 2 })
  })

  it('maps remaining descriptors to i18n keys and vars (null when nothing to render)', () => {
    expect(getRemainingTimeMessage({ kind: 'none' })).toBeNull()
    expect(getRemainingTimeMessage({ kind: 'overdue' })).toEqual({ key: 'remainingOverdue' })
    expect(getRemainingTimeMessage({ kind: 'hours', hours: 3 })).toEqual({
      key: 'remainingHours',
      vars: { hours: 3 },
    })
    expect(getRemainingTimeMessage({ kind: 'days', days: 2 })).toEqual({
      key: 'remainingDays',
      vars: { days: 2 },
    })
  })
})

describe('homeworkLogic form and datetime helpers', () => {
  it('validates required title and class_id', () => {
    expect(validateHomeworkForm({ title: '   ', classId: null })).toEqual({
      title: 'errorTitleRequired',
      class_id: 'errorClassRequired',
    })
    expect(validateHomeworkForm({ title: '练习册', classId: 1 })).toEqual({})
  })

  it('converts datetime-local values to naive local ISO seconds and back without timezone shift', () => {
    expect(toLocalIsoDateTime('')).toBeNull()
    expect(toLocalIsoDateTime('   ')).toBeNull()
    expect(toLocalIsoDateTime('2026-12-30T12:30')).toBe('2026-12-30T12:30:00')
    expect(toLocalIsoDateTime('2026-12-30T12:30:45')).toBe('2026-12-30T12:30:45')
    expect(toDateTimeLocalInput(null)).toBe('')
    expect(toDateTimeLocalInput(undefined)).toBe('')
    expect(toDateTimeLocalInput('2026-12-30T12:30:00')).toBe('2026-12-30T12:30')
    // Round-trip local wall time.
    const iso = toLocalIsoDateTime('2027-01-05T08:05')
    expect(iso).toBe('2027-01-05T08:05:00')
    expect(toDateTimeLocalInput(iso)).toBe('2027-01-05T08:05')
  })

  it('derives isStaff from admin/class_teacher/teacher flags only', () => {
    expect(isStaffUser({ isAdmin: true, isClassTeacher: false, isTeacher: false })).toBe(true)
    expect(isStaffUser({ isAdmin: false, isClassTeacher: true, isTeacher: false })).toBe(true)
    expect(isStaffUser({ isAdmin: false, isClassTeacher: false, isTeacher: true })).toBe(true)
    expect(isStaffUser({ isAdmin: false, isClassTeacher: false, isTeacher: false })).toBe(false)
  })
})
