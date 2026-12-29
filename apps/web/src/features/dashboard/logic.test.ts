import { describe, expect, it } from 'vitest'
import {
  buildQuerySearch,
  computeExamProgressCounts,
  conductScoreClass,
  formatDueDateTime,
  formatSignedScore,
  getHomeworkStatusMeta,
  resolveInitialExamClassId,
  topConductRows,
} from './logic'
import type { ConductSummaryItem } from './types'

const conductRows: ConductSummaryItem[] = [
  { student_id: 1, student_name: 'A', term_id: 1, total_score: 5 },
  { student_id: 2, student_name: 'B', term_id: 1, total_score: 30 },
  { student_id: 3, student_name: 'C', term_id: 1, total_score: -4 },
  { student_id: 4, student_name: 'D', term_id: 1, total_score: 22 },
  { student_id: 5, student_name: 'E', term_id: 1, total_score: 12 },
  { student_id: 6, student_name: 'F', term_id: 1, total_score: 0 },
  { student_id: 7, student_name: 'G', term_id: 1, total_score: 40 },
  { student_id: 8, student_name: 'H', term_id: 1, total_score: 18 },
]

describe('dashboard pure logic', () => {
  it('sorts conduct summary desc by total_score and slices top N without mutating input', () => {
    const original = conductRows.map((r) => ({ ...r }))
    const top = topConductRows(conductRows, 6)
    expect(top.map((r) => r.student_id)).toEqual([7, 2, 4, 8, 5, 1])
    expect(top).toHaveLength(6)
    expect(conductRows).toEqual(original)
    expect(topConductRows(null, 6)).toEqual([])
    expect(topConductRows(undefined)).toEqual([])
  })

  it('formats signed conduct scores and maps score color classes', () => {
    expect(formatSignedScore(15)).toBe('+15')
    expect(formatSignedScore(-6)).toBe('-6')
    expect(formatSignedScore(0)).toBe('0')
    expect(formatSignedScore(null)).toBe('-')
    expect(formatSignedScore(undefined)).toBe('-')

    expect(conductScoreClass(3)).toBe('text-success')
    expect(conductScoreClass(-1)).toBe('text-destructive')
    expect(conductScoreClass(0)).toBe('text-foreground')
    expect(conductScoreClass(null)).toBe('text-foreground')
  })

  it('maps all six homework due statuses and unknown fallback to badge variants', () => {
    expect(getHomeworkStatusMeta('overdue')).toEqual({ kind: 'overdue', variant: 'destructive' })
    expect(getHomeworkStatusMeta('due_soon')).toEqual({ kind: 'due_soon', variant: 'warning' })
    expect(getHomeworkStatusMeta('ongoing')).toEqual({ kind: 'ongoing', variant: 'success' })
    expect(getHomeworkStatusMeta('no_due')).toEqual({ kind: 'no_due', variant: 'secondary' })
    expect(getHomeworkStatusMeta('archived')).toEqual({ kind: 'archived', variant: 'secondary' })
    expect(getHomeworkStatusMeta('mystery')).toEqual({ kind: 'unknown', variant: 'secondary' })
    expect(getHomeworkStatusMeta(null)).toEqual({ kind: 'unknown', variant: 'secondary' })
    expect(getHomeworkStatusMeta(undefined)).toEqual({ kind: 'unknown', variant: 'secondary' })
  })

  it('formats local datetime as M/D HH:mm without timezone suffix and handles invalid/null', () => {
    expect(formatDueDateTime('2026-12-29T08:05:00')).toBe('12/29 08:05')
    expect(formatDueDateTime('2027-01-03T09:00:00')).toBe('1/3 09:00')
    expect(formatDueDateTime('2026-12-29T23:59:59')).toBe('12/29 23:59')
    expect(formatDueDateTime('not-a-date')).toBe('')
    expect(formatDueDateTime('')).toBe('')
    expect(formatDueDateTime(null)).toBe('')
    expect(formatDueDateTime(undefined)).toBe('')
  })

  it('counts rank improvement and regression excluding null, zero and non-numeric changes', () => {
    const counts = computeExamProgressCounts([
      { rank_change: 3 },
      { rank_change: 1 },
      { rank_change: -2 },
      { rank_change: 0 },
      { rank_change: null },
      {},
      { rank_change: Number.NaN },
    ])
    expect(counts).toEqual({ up: 2, down: 1 })
    expect(computeExamProgressCounts(null)).toEqual({ up: 0, down: 0 })
    expect(computeExamProgressCounts(undefined)).toEqual({ up: 0, down: 0 })
  })

  it('builds query search strings skipping empty/nullish values and URL-encoding values', () => {
    const search = buildQuerySearch({
      class_id: 2,
      semester: '2026春季',
      exam_type: '期中&末考',
      exam_date: '',
      subject_id: undefined,
      term_id: null,
    })
    expect(search.startsWith('?')).toBe(true)
    expect(search).toContain('%26')
    const sp = new URLSearchParams(search.slice(1))
    expect(sp.get('class_id')).toBe('2')
    expect(sp.get('semester')).toBe('2026春季')
    expect(sp.get('exam_type')).toBe('期中&末考')
    expect(sp.has('exam_date')).toBe(false)
    expect(sp.has('subject_id')).toBe(false)
    expect(sp.has('term_id')).toBe(false)

    expect(buildQuerySearch({})).toBe('')
    expect(buildQuerySearch({ a: '', b: null, c: undefined })).toBe('')
    expect(buildQuerySearch({ class_id: 0 })).toBe('?class_id=0')
  })

  it('resolves initial exam class id from own class when present, else first class or null', () => {
    const classes = [
      { id: 11, name: '一班' },
      { id: 22, name: '二班' },
    ]
    expect(resolveInitialExamClassId(classes, 22)).toBe(22)
    expect(resolveInitialExamClassId(classes, '22')).toBe(22)
    expect(resolveInitialExamClassId(classes, 99)).toBe(11)
    expect(resolveInitialExamClassId(classes, null)).toBe(11)
    expect(resolveInitialExamClassId(classes, undefined)).toBe(11)
    expect(resolveInitialExamClassId(classes, 'abc')).toBe(11)
    expect(resolveInitialExamClassId([], 22)).toBeNull()
    expect(resolveInitialExamClassId(null, 22)).toBeNull()
  })
})
