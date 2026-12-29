import type { BadgeVariant } from '@teacher-desk/ui'
import type { ParentStatsResponse } from './types'

export const PARENT_CODE_LENGTH = 8
export const PARENT_PAGE_SIZE = 10
export const HOME_RECENT_SCORES_PAGE_SIZE = 5
export const DEFAULT_SEMESTER_OPTIONS: readonly string[] = [
  '2025-2',
  '2025-1',
  '2024-2',
  '2024-1',
]

export type ParentCodeInvalidReason = 'required' | 'length' | 'format'

export type ParentCodeValidation =
  | { valid: true; code: string }
  | { valid: false; code: string; reason: ParentCodeInvalidReason }

/** Trims surrounding whitespace and uppercases ASCII letters (generated codes are uppercase hex). */
export function normalizeParentCode(raw: string): string {
  return String(raw ?? '').trim().toUpperCase()
}

/**
 * 8-character parent code rule matching legacy required + min/max 8 checks, plus rejecting
 * embedded whitespace/punctuation so stray characters do not get sent on the wire.
 */
export function validateParentCode(raw: string): ParentCodeValidation {
  const code = normalizeParentCode(raw)
  if (code.length === 0) {
    return { valid: false, code, reason: 'required' }
  }
  if (code.length !== PARENT_CODE_LENGTH) {
    return { valid: false, code, reason: 'length' }
  }
  if (!/^[A-Z0-9]{8}$/.test(code)) {
    return { valid: false, code, reason: 'format' }
  }
  return { valid: true, code }
}

/** Maps backend verify invalid message to a localized message category (never renders raw Chinese server text). */
export function mapVerifyInvalidReason(message?: string | null): 'expired' | 'invalid' {
  const text = String(message ?? '')
  if (text.includes('过期') || text.toLowerCase().includes('expired')) {
    return 'expired'
  }
  return 'invalid'
}

/** Exact legacy getScoreType thresholds: >=90 success, >=80 default, >=60 warning, else destructive. */
export function scoreBadgeVariant(score: number | null | undefined): BadgeVariant {
  if (typeof score !== 'number' || !Number.isFinite(score)) return 'secondary'
  if (score >= 90) return 'success'
  if (score >= 80) return 'default'
  if (score >= 60) return 'warning'
  return 'destructive'
}

export type ExamTypeMessageKey =
  | 'examTypeMidterm'
  | 'examTypeFinal'
  | 'examTypeQuiz'
  | 'examTypeExam'

/** Legacy { midterm: '期中', final: '期末', quiz: '测验', exam: '考试' } -> parent namespace keys. */
export function examTypeMessageKey(type: string | null | undefined): ExamTypeMessageKey | null {
  switch (type) {
    case 'midterm':
      return 'examTypeMidterm'
    case 'final':
      return 'examTypeFinal'
    case 'quiz':
      return 'examTypeQuiz'
    case 'exam':
      return 'examTypeExam'
    default:
      return null
  }
}

/** Raw score display exactly like legacy interpolation (`85` stays `85`, never percent-scaled). */
export function formatRawScoreValue(score: number | null | undefined): string {
  if (typeof score !== 'number' || !Number.isFinite(score)) return '-'
  return String(score)
}

/**
 * Legacy scores page average: filter truthy numeric scores then `avg.toFixed(1)`.
 * Returns `'-'` when there are no truthy numeric scores (never NaN/Infinity, never scaled).
 */
export function computePageAverageScore(
  scores: ReadonlyArray<{ score: number | null | undefined }>,
): string {
  const valid = scores.filter(
    (item) => typeof item.score === 'number' && Number.isFinite(item.score) && item.score !== 0,
  )
  if (valid.length === 0) return '-'
  const sum = valid.reduce((acc, item) => acc + Number(item.score), 0)
  return (sum / valid.length).toFixed(1)
}

function formatFiniteNumber(value: number, maxFractionDigits: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: maxFractionDigits,
    useGrouping: false,
  }).format(value)
}

/**
 * Home average score display from backend `/stats`: raw average points (rounded by backend to 2 decimals).
 * Shows `'-'` when there are no exams (`total_exams <= 0`); real `0` average with exams shows `'0'`.
 */
export function formatHomeAverageDisplay(
  stats: Pick<ParentStatsResponse, 'average_score' | 'total_exams'> | null | undefined,
  locale = 'zh-CN',
): string {
  if (!stats || !Number.isFinite(stats.total_exams) || stats.total_exams <= 0) return '-'
  if (typeof stats.average_score !== 'number' || !Number.isFinite(stats.average_score)) return '-'
  return formatFiniteNumber(stats.average_score, 2, locale)
}

/** Backend `attendance_rate` is already 0..100 (e.g. 95 = 95%), so format number only and never rescale. */
export function formatHomeAttendanceDisplay(
  rate: number | null | undefined,
  locale = 'zh-CN',
): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '-'
  return formatFiniteNumber(rate, 2, locale)
}

/** Legacy homework overdue rule: missing due date is not overdue; otherwise due < now. */
export function isHomeworkOverdue(
  dueDate: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!dueDate) return false
  const date = dueDate instanceof Date ? dueDate : new Date(dueDate)
  if (Number.isNaN(date.getTime())) return false
  return date.getTime() < now.getTime()
}

export function homeworkDueStatusVariant(
  dueDate: string | Date | null | undefined,
  now: Date = new Date(),
): 'destructive' | 'success' {
  return isHomeworkOverdue(dueDate, now) ? 'destructive' : 'success'
}

export function homeworkDueStatusMessageKey(
  dueDate: string | Date | null | undefined,
  now: Date = new Date(),
): 'homeworkOverdue' | 'homeworkInProgress' {
  return isHomeworkOverdue(dueDate, now) ? 'homeworkOverdue' : 'homeworkInProgress'
}

/** Legacy getPriorityType `{ normal: 'info', important: 'warning', urgent: 'danger' }` mapped to Badge variants. */
export function notificationPriorityVariant(
  priority: string | null | undefined,
): 'secondary' | 'warning' | 'destructive' {
  if (priority === 'important') return 'warning'
  if (priority === 'urgent') return 'destructive'
  return 'secondary'
}

/** Legacy getPriorityText: unknown priority falls back to normal ("普通"). */
export function notificationPriorityMessageKey(
  priority: string | null | undefined,
): 'priorityNormal' | 'priorityImportant' | 'priorityUrgent' {
  if (priority === 'important') return 'priorityImportant'
  if (priority === 'urgent') return 'priorityUrgent'
  return 'priorityNormal'
}

export interface ScoreClientFilter {
  subjectName?: string
  examType?: string
}

/** Client-side subject/exam-type filter over loaded score rows (empty string means all). */
export function filterScoresByCriteria<T extends { subject_name: string | null; exam_type: string | null }>(
  items: readonly T[],
  filter: ScoreClientFilter,
): T[] {
  const subject = filter.subjectName ?? ''
  const examType = filter.examType ?? ''
  return items.filter((item) => {
    if (subject !== '' && item.subject_name !== subject) return false
    if (examType !== '' && item.exam_type !== examType) return false
    return true
  })
}

/** Union of legacy preset semester options and observed semesters, sorted descending (YYYY-S sorts chronologically). */
export function collectScoreSemesters(
  items: ReadonlyArray<{ semester: string | null | undefined }>,
  baseOptions: readonly string[] = DEFAULT_SEMESTER_OPTIONS,
): string[] {
  const set = new Set<string>(baseOptions)
  for (const item of items) {
    if (item.semester) set.add(item.semester)
  }
  return [...set].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
}

export function collectDistinctValues(values: ReadonlyArray<string | null | undefined>): string[] {
  const set = new Set<string>()
  for (const value of values) {
    if (value) set.add(value)
  }
  return [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

/** Safe localStorage read for SSR/test/privacy-mode resilience. */
export function readStorageItem(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
