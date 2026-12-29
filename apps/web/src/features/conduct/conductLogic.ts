import type { ConductOrder, ConductSortBy } from './types'

export type { ConductOrder, ConductSortBy }

export type ConductScoreTone = 'positive' | 'negative' | 'zero'

export type ConductFormErrorKey =
  | 'errorScoreRequired'
  | 'errorScoreInteger'
  | 'errorTimeRequired'
  | 'errorTimeInvalid'
  | 'errorRemarkTooLong'

export interface ConductDetailFormValues {
  score: number | null
  record_time: string
  remark: string
}

export interface ConductDetailFormErrors {
  score?: ConductFormErrorKey
  record_time?: ConductFormErrorKey
  remark?: ConductFormErrorKey
}

export function formatScore(score: number): string {
  if (score > 0) return `+${score}`
  return String(score)
}

export function scoreTone(score: number): ConductScoreTone {
  if (score > 0) return 'positive'
  if (score < 0) return 'negative'
  return 'zero'
}

export function validateConductDetailForm(
  values: ConductDetailFormValues,
): ConductDetailFormErrors {
  const errors: ConductDetailFormErrors = {}

  if (values.score === null || values.score === undefined) {
    errors.score = 'errorScoreRequired'
  } else if (!Number.isFinite(values.score) || !Number.isInteger(values.score)) {
    errors.score = 'errorScoreInteger'
  }

  const rawTime = (values.record_time ?? '').trim()
  if (!rawTime) {
    errors.record_time = 'errorTimeRequired'
  } else if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawTime) ||
    Number.isNaN(new Date(rawTime).getTime())
  ) {
    errors.record_time = 'errorTimeInvalid'
  }

  if ((values.remark ?? '').length > 200) {
    errors.remark = 'errorRemarkTooLong'
  }

  return errors
}

export function normalizeRecordTime(value: string): string {
  const base = (value ?? '').trim().replace(' ', 'T')
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(base)) return `${base}:00`
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(base)) return base.slice(0, 19)
  return base
}

export function toDateTimeLocalValue(value: string | null | undefined): string {
  if (!value) return ''
  const normalized = value.replace(' ', 'T')
  return normalized.length >= 16 ? normalized.slice(0, 16) : normalized
}

export function nowRecordTimeLocal(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d}T${hh}:${mm}`
}

export function parsePositiveIntParam(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!/^[1-9]\d*$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

export interface InitialDetailQuery {
  class_id: number | null
  term_id: number | null
  student_id: number | null
  order: ConductOrder
}

export interface InitialScoreQuery {
  class_id: number | null
  term_id: number | null
  sort_by: ConductSortBy
  order: ConductOrder
}

export function readInitialDetailQuery(searchParams: URLSearchParams): InitialDetailQuery {
  const orderParam = searchParams.get('order')
  return {
    class_id: parsePositiveIntParam(searchParams.get('class_id')),
    term_id:
      parsePositiveIntParam(searchParams.get('term_id')) ??
      parsePositiveIntParam(searchParams.get('semester')),
    student_id: parsePositiveIntParam(searchParams.get('student_id')),
    order: orderParam === 'asc' ? 'asc' : 'desc',
  }
}

export function readInitialScoreQuery(searchParams: URLSearchParams): InitialScoreQuery {
  const sortParam = searchParams.get('sort_by')
  const orderParam = searchParams.get('order')
  return {
    class_id: parsePositiveIntParam(searchParams.get('class_id')),
    term_id: parsePositiveIntParam(searchParams.get('term_id')),
    sort_by: sortParam === 'score' ? 'score' : 'name',
    order: orderParam === 'desc' ? 'desc' : 'asc',
  }
}

export interface ConductDetailsUrlParams {
  class_id?: number | null
  term_id?: number | null
  student_id?: number | null
  order?: ConductOrder | null
}

export interface ConductScoresUrlParams {
  class_id?: number | null
  term_id?: number | null
  sort_by?: ConductSortBy | null
  order?: ConductOrder | null
}

function appendParam(sp: URLSearchParams, key: string, value: number | string | null | undefined) {
  if (value !== null && value !== undefined && value !== '') {
    sp.set(key, String(value))
  }
}

export function buildConductDetailsUrl(params: ConductDetailsUrlParams): string {
  const sp = new URLSearchParams()
  appendParam(sp, 'class_id', params.class_id)
  appendParam(sp, 'term_id', params.term_id)
  appendParam(sp, 'student_id', params.student_id)
  appendParam(sp, 'order', params.order)
  const qs = sp.toString()
  return qs ? `/conduct-details?${qs}` : '/conduct-details'
}

export function buildConductScoresUrl(params: ConductScoresUrlParams): string {
  const sp = new URLSearchParams()
  appendParam(sp, 'class_id', params.class_id)
  appendParam(sp, 'term_id', params.term_id)
  appendParam(sp, 'sort_by', params.sort_by)
  appendParam(sp, 'order', params.order)
  const qs = sp.toString()
  return qs ? `/conduct-scores?${qs}` : '/conduct-scores'
}

export function normalizeOwnClassId(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? n : null
}
