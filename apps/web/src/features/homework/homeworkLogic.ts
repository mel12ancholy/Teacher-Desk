import type {
  DueStatus,
  DueStatusMeta,
  RemainingDescriptor,
  RemainingMessage,
} from './types'

const HOUR_MS = 3600 * 1000
const DAY_HOURS = 24

export const DUE_STATUS_META: Record<DueStatus, DueStatusMeta> = {
  archived: { labelKey: 'dueStatusArchived', variant: 'secondary' },
  overdue: { labelKey: 'dueStatusOverdue', variant: 'destructive' },
  due_soon: { labelKey: 'dueStatusDueSoon', variant: 'warning' },
  ongoing: { labelKey: 'dueStatusOngoing', variant: 'success' },
  no_due: { labelKey: 'dueStatusNoDue', variant: 'outline' },
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

export function getDueStatusMeta(value: string | null | undefined): DueStatusMeta {
  if (typeof value === 'string' && hasOwn(DUE_STATUS_META, value)) {
    return DUE_STATUS_META[value as DueStatus]
  }
  return { labelKey: null, variant: 'secondary' }
}

export function computeDueStatus(
  item: { is_archived: boolean; due_date?: string | null },
  now: Date = new Date(),
): DueStatus {
  if (item.is_archived) return 'archived'
  if (!item.due_date) return 'no_due'
  const dueMs = new Date(item.due_date).getTime()
  if (Number.isNaN(dueMs)) return 'no_due'
  const diff = dueMs - now.getTime()
  if (diff < 0) return 'overdue'
  if (diff <= DAY_HOURS * HOUR_MS) return 'due_soon'
  return 'ongoing'
}

export function computeRemainingTime(
  item: { is_archived: boolean; due_date?: string | null },
  now: Date = new Date(),
): RemainingDescriptor {
  if (item.is_archived || !item.due_date) return { kind: 'none' }
  const dueMs = new Date(item.due_date).getTime()
  if (Number.isNaN(dueMs)) return { kind: 'none' }
  const ms = dueMs - now.getTime()
  if (ms < 0) return { kind: 'overdue' }
  const hours = Math.floor(ms / HOUR_MS)
  if (hours < DAY_HOURS) return { kind: 'hours', hours }
  return { kind: 'days', days: Math.floor(hours / DAY_HOURS) }
}

export function getRemainingTimeMessage(desc: RemainingDescriptor): RemainingMessage | null {
  switch (desc.kind) {
    case 'overdue':
      return { key: 'remainingOverdue' }
    case 'hours':
      return { key: 'remainingHours', vars: { hours: desc.hours } }
    case 'days':
      return { key: 'remainingDays', vars: { days: desc.days } }
    default:
      return null
  }
}

export interface HomeworkFormValues {
  title: string
  classId: number | null
}

export interface HomeworkFormErrors {
  title?: 'errorTitleRequired'
  class_id?: 'errorClassRequired'
}

export function validateHomeworkForm(values: HomeworkFormValues): HomeworkFormErrors {
  const errors: HomeworkFormErrors = {}
  if (!values.title || values.title.trim() === '') {
    errors.title = 'errorTitleRequired'
  }
  if (values.classId === null || values.classId === undefined) {
    errors.class_id = 'errorClassRequired'
  }
  return errors
}

const LOCAL_DATETIME_PATTERN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/

/**
 * Serializes `datetime-local` input to naive local ISO `YYYY-MM-DDTHH:mm:ss` so the
 * backend (SQLite naive local datetime vs datetime.now()) compares wall time without
 * UTC offset shifts.
 */
export function toLocalIsoDateTime(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  const match = LOCAL_DATETIME_PATTERN.exec(trimmed)
  if (!match) return trimmed
  return match[2] !== undefined ? `${match[1]}:${match[2]}` : `${match[1]}:00`
}

export function isValidDateTimeLocalInput(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return true
  return LOCAL_DATETIME_PATTERN.test(trimmed)
}

export function toDateTimeLocalInput(value?: string | null): string {
  if (value === null || value === undefined) return ''
  const trimmed = value.trim()
  if (trimmed === '') return ''
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(trimmed)
  if (match && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    return match[1]
  }
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}

export function isStaffUser(flags: {
  isAdmin: boolean
  isClassTeacher: boolean
  isTeacher: boolean
}): boolean {
  return flags.isAdmin || flags.isClassTeacher || flags.isTeacher
}
