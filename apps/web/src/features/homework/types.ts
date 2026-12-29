import type { BadgeVariant } from '@teacher-desk/ui'

export interface ClassItem {
  id: number
  name: string
  grade?: string | number | null
}

export interface SubjectItem {
  id: number
  name: string
}

export type DueStatus = 'archived' | 'overdue' | 'due_soon' | 'ongoing' | 'no_due'

export interface DueStatusMeta {
  labelKey: string | null
  variant: BadgeVariant
}

export interface HomeworkItem {
  id: number
  title: string
  content?: string | null
  class_id: number
  subject_id?: number | null
  due_date?: string | null
  created_by?: number | null
  created_at?: string
  updated_at?: string | null
  class_name?: string | null
  subject_name?: string | null
  creator_name?: string | null
  is_archived: boolean
  due_status?: string | null
}

export interface HomeworkListResponse {
  total: number
  data: HomeworkItem[]
}

export interface HomeworkCreateBody {
  title: string
  content?: string | null
  class_id: number
  subject_id?: number | null
  due_date?: string | null
}

export interface HomeworkUpdateBody {
  title?: string
  content?: string | null
  subject_id?: number | null
  due_date?: string | null
}

export type RemainingDescriptor =
  | { kind: 'none' }
  | { kind: 'overdue' }
  | { kind: 'hours'; hours: number }
  | { kind: 'days'; days: number }

export interface RemainingMessage {
  key: 'remainingOverdue' | 'remainingHours' | 'remainingDays'
  vars?: { hours: number } | { days: number }
}
