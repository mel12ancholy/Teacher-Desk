import { describe, expect, it } from 'vitest'
import {
  computePageAverageScore,
  collectDistinctValues,
  collectScoreSemesters,
  examTypeMessageKey,
  filterScoresByCriteria,
  formatHomeAttendanceDisplay,
  formatHomeAverageDisplay,
  formatRawScoreValue,
  homeworkDueStatusMessageKey,
  homeworkDueStatusVariant,
  isHomeworkOverdue,
  mapVerifyInvalidReason,
  normalizeParentCode,
  notificationPriorityMessageKey,
  notificationPriorityVariant,
  scoreBadgeVariant,
  validateParentCode,
} from './domain'
import type { ParentScoreItem } from './types'

const score = (overrides: Partial<ParentScoreItem>): ParentScoreItem => ({
  id: 1,
  subject_name: '数学',
  score: 80,
  exam_type: 'midterm',
  exam_date: '2025-10-01',
  semester: '2025-2',
  ...overrides,
})

describe('parent domain pure helpers', () => {
  it('normalizes parent code with trim and uppercase and validates 7/8/9 boundaries', () => {
    expect(normalizeParentCode(' abcd1234 ')).toBe('ABCD1234')
    expect(validateParentCode('')).toEqual({ valid: false, code: '', reason: 'required' })
    expect(validateParentCode('   ')).toEqual({ valid: false, code: '', reason: 'required' })

    const seven = validateParentCode('1234567')
    expect(seven.valid).toBe(false)
    if (!seven.valid) expect(seven.reason).toBe('length')

    expect(validateParentCode('ABCD1234')).toEqual({ valid: true, code: 'ABCD1234' })
    expect(validateParentCode('  abcd1234  ')).toEqual({ valid: true, code: 'ABCD1234' })
    expect(validateParentCode('ZZZZZZZZ')).toEqual({ valid: true, code: 'ZZZZZZZZ' })

    const nine = validateParentCode('ABCD12345')
    expect(nine.valid).toBe(false)
    if (!nine.valid) expect(nine.reason).toBe('length')
  })

  it('rejects invalid non-alphanumeric characters even at 8 chars', () => {
    for (const bad of ['ABCD 234', 'ABCD-123', '中文ABCD12', 'ABCD123!']) {
      const result = validateParentCode(bad)
      expect(result.valid).toBe(false)
      if (!result.valid) expect(result.reason).toBe('format')
    }
  })

  it('maps backend invalid-code message to localized reason key category', () => {
    expect(mapVerifyInvalidReason('家长码已过期')).toBe('expired')
    expect(mapVerifyInvalidReason('家长码无效')).toBe('invalid')
    expect(mapVerifyInvalidReason('expired token')).toBe('expired')
    expect(mapVerifyInvalidReason(undefined)).toBe('invalid')
    expect(mapVerifyInvalidReason(null)).toBe('invalid')
  })

  it('maps score badge variants using exact legacy thresholds', () => {
    expect(scoreBadgeVariant(90)).toBe('success')
    expect(scoreBadgeVariant(95)).toBe('success')
    expect(scoreBadgeVariant(89.9)).toBe('default')
    expect(scoreBadgeVariant(80)).toBe('default')
    expect(scoreBadgeVariant(79)).toBe('warning')
    expect(scoreBadgeVariant(60)).toBe('warning')
    expect(scoreBadgeVariant(59)).toBe('destructive')
    expect(scoreBadgeVariant(0)).toBe('destructive')
    expect(scoreBadgeVariant(null)).toBe('secondary')
    expect(scoreBadgeVariant(Number.NaN)).toBe('secondary')
  })

  it('maps legacy exam types and falls back safely for unknown types', () => {
    expect(examTypeMessageKey('midterm')).toBe('examTypeMidterm')
    expect(examTypeMessageKey('final')).toBe('examTypeFinal')
    expect(examTypeMessageKey('quiz')).toBe('examTypeQuiz')
    expect(examTypeMessageKey('exam')).toBe('examTypeExam')
    expect(examTypeMessageKey('月考')).toBeNull()
    expect(examTypeMessageKey(null)).toBeNull()
  })

  it('formats raw score without percent scaling and computes legacy page average safely', () => {
    expect(formatRawScoreValue(85)).toBe('85')
    expect(formatRawScoreValue(85.5)).toBe('85.5')
    expect(formatRawScoreValue(0)).toBe('0')
    expect(formatRawScoreValue(null)).toBe('-')
    expect(formatRawScoreValue(undefined)).toBe('-')

    expect(computePageAverageScore([{ score: 80 }, { score: 90 }])).toBe('85.0')
    expect(computePageAverageScore([{ score: 85 }])).toBe('85.0')
    expect(computePageAverageScore([])).toBe('-')
    // Legacy `filter(s => s.score)` rule: never divide by zero or emit NaN/Infinity.
    expect(computePageAverageScore([{ score: 0 }])).toBe('-')
    expect(computePageAverageScore([{ score: null }])).toBe('-')
  })

  it('formats backend stats display values without NaN/Infinity and without percent rescaling', () => {
    expect(formatHomeAverageDisplay({ average_score: 85.25, total_exams: 4 })).toBe('85.25')
    expect(formatHomeAverageDisplay({ average_score: 0, total_exams: 2 })).toBe('0')
    expect(formatHomeAverageDisplay({ average_score: 0, total_exams: 0 })).toBe('-')
    expect(formatHomeAverageDisplay({ average_score: Number.NaN, total_exams: 3 })).toBe('-')
    expect(formatHomeAverageDisplay(null)).toBe('-')

    // Backend attendance_rate is already 0..100 (e.g. 95 means 95%).
    expect(formatHomeAttendanceDisplay(95)).toBe('95')
    expect(formatHomeAttendanceDisplay(95.456)).toBe('95.46')
    expect(formatHomeAttendanceDisplay(0)).toBe('0')
    expect(formatHomeAttendanceDisplay(null)).toBe('-')
    expect(formatHomeAttendanceDisplay(Number.POSITIVE_INFINITY)).toBe('-')
  })

  it('evaluates homework due/overdue status against reference time', () => {
    const now = new Date('2026-01-10T12:00:00.000Z')
    expect(isHomeworkOverdue('2026-01-09T12:00:00.000Z', now)).toBe(true)
    expect(isHomeworkOverdue('2026-01-11T12:00:00.000Z', now)).toBe(false)
    expect(isHomeworkOverdue('2026-01-10T12:00:00.000Z', now)).toBe(false)
    expect(isHomeworkOverdue(null, now)).toBe(false)
    expect(isHomeworkOverdue(undefined, now)).toBe(false)
    expect(isHomeworkOverdue('', now)).toBe(false)
    expect(isHomeworkOverdue('not-a-date', now)).toBe(false)

    expect(homeworkDueStatusVariant('2026-01-09T12:00:00.000Z', now)).toBe('destructive')
    expect(homeworkDueStatusMessageKey('2026-01-09T12:00:00.000Z', now)).toBe('homeworkOverdue')
    expect(homeworkDueStatusVariant('2026-01-11T12:00:00.000Z', now)).toBe('success')
    expect(homeworkDueStatusMessageKey(null, now)).toBe('homeworkInProgress')
  })

  it('maps notification priority badge and text with legacy fallback', () => {
    expect(notificationPriorityVariant('normal')).toBe('secondary')
    expect(notificationPriorityVariant('important')).toBe('warning')
    expect(notificationPriorityVariant('urgent')).toBe('destructive')
    expect(notificationPriorityVariant('unknown')).toBe('secondary')

    expect(notificationPriorityMessageKey('normal')).toBe('priorityNormal')
    expect(notificationPriorityMessageKey('important')).toBe('priorityImportant')
    expect(notificationPriorityMessageKey('urgent')).toBe('priorityUrgent')
    expect(notificationPriorityMessageKey('unknown')).toBe('priorityNormal')
    expect(notificationPriorityMessageKey(null)).toBe('priorityNormal')
  })

  it('filters scores client-side by subject and exam type', () => {
    const items = [
      score({ id: 1, subject_name: '数学', exam_type: 'midterm', score: 85 }),
      score({ id: 2, subject_name: '语文', exam_type: 'final', score: 90 }),
      score({ id: 3, subject_name: '数学', exam_type: 'final', score: 77 }),
    ]
    expect(filterScoresByCriteria(items, {})).toHaveLength(3)
    expect(filterScoresByCriteria(items, { subjectName: '数学' }).map((i) => i.id)).toEqual([1, 3])
    expect(filterScoresByCriteria(items, { examType: 'final' }).map((i) => i.id)).toEqual([2, 3])
    expect(
      filterScoresByCriteria(items, { subjectName: '数学', examType: 'final' }).map((i) => i.id),
    ).toEqual([3])
    expect(filterScoresByCriteria(items, { subjectName: '', examType: '' })).toHaveLength(3)
  })

  it('collects distinct semesters and values deterministically including legacy presets', () => {
    const items = [score({ semester: '2026-1' }), score({ semester: '2025-1' }), score({ semester: null })]
    const semesters = collectScoreSemesters(items)
    expect(semesters).toContain('2026-1')
    expect(semesters).toContain('2025-2')
    expect(semesters).toContain('2024-1')
    expect(new Set(semesters).size).toBe(semesters.length)
    expect(semesters.indexOf('2025-2')).toBeLessThan(semesters.indexOf('2025-1'))
    expect(semesters.indexOf('2025-1')).toBeLessThan(semesters.indexOf('2024-2'))

    expect(collectDistinctValues(['数学', '语文', '数学', null, '', undefined])).toEqual(['数学', '语文'])
  })
})
