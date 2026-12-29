import type { BadgeVariant } from '@teacher-desk/ui'
import type { ClassItem, ConductSummaryItem } from './types'

export function topConductRows(
  rows: ConductSummaryItem[] | null | undefined,
  limit = 6,
): ConductSummaryItem[] {
  const list = Array.isArray(rows) ? [...rows] : []
  list.sort((a, b) => {
    const av = typeof a.total_score === 'number' && Number.isFinite(a.total_score) ? a.total_score : 0
    const bv = typeof b.total_score === 'number' && Number.isFinite(b.total_score) ? b.total_score : 0
    return bv - av
  })
  return list.slice(0, Math.max(0, limit))
}

export function formatSignedScore(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return '-'
  return score > 0 ? `+${score}` : `${score}`
}

export function conductScoreClass(score: number | null | undefined): string {
  if (typeof score === 'number' && Number.isFinite(score)) {
    if (score > 0) return 'text-success'
    if (score < 0) return 'text-destructive'
  }
  return 'text-foreground'
}

export type HomeworkStatusKind = 'overdue' | 'due_soon' | 'ongoing' | 'no_due' | 'archived' | 'unknown'

export function getHomeworkStatusMeta(status: string | null | undefined): {
  kind: HomeworkStatusKind
  variant: BadgeVariant
} {
  switch (status) {
    case 'overdue':
      return { kind: 'overdue', variant: 'destructive' }
    case 'due_soon':
      return { kind: 'due_soon', variant: 'warning' }
    case 'ongoing':
      return { kind: 'ongoing', variant: 'success' }
    case 'no_due':
      return { kind: 'no_due', variant: 'secondary' }
    case 'archived':
      return { kind: 'archived', variant: 'secondary' }
    default:
      return { kind: 'unknown', variant: 'secondary' }
  }
}

export function formatDueDateTime(value: string | null | undefined): string {
  if (!value || typeof value !== 'string') return ''
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return ''
  const month = dt.getMonth() + 1
  const day = dt.getDate()
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${month}/${day} ${hh}:${mm}`
}

export function computeExamProgressCounts(
  rankings: Array<{ rank_change?: number | null }> | null | undefined,
): { up: number; down: number } {
  let up = 0
  let down = 0
  for (const r of Array.isArray(rankings) ? rankings : []) {
    const change = r?.rank_change
    if (typeof change !== 'number' || !Number.isFinite(change)) continue
    if (change > 0) up += 1
    else if (change < 0) down += 1
  }
  return { up, down }
}

export function buildQuerySearch(
  params: Record<string, string | number | null | undefined>,
): string {
  const sp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue
    sp.append(key, String(value))
  }
  const str = sp.toString()
  return str ? `?${str}` : ''
}

function toPositiveInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim())
    return Number.isInteger(n) && n > 0 ? n : null
  }
  return null
}

export function resolveInitialExamClassId(
  classes: ClassItem[] | null | undefined,
  ownClassId: number | string | null | undefined,
): number | null {
  const list = Array.isArray(classes) ? classes : []
  if (!list.length) return null
  const parsed = toPositiveInt(ownClassId)
  if (parsed !== null && list.some((c) => c.id === parsed)) return parsed
  return list[0]?.id ?? null
}
