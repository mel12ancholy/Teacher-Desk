import type { BadgeVariant } from '@teacher-desk/ui'

export interface ClassItem {
  id: number
  name: string
}

export type NotificationPriority = 'normal' | 'important' | 'urgent'

export interface PriorityMeta {
  labelKey: 'priorityNormal' | 'priorityImportant' | 'priorityUrgent'
  variant: BadgeVariant
}

export interface NotificationItem {
  id: number
  title: string
  content?: string | null
  priority: string
  is_pinned: boolean
  class_id?: number | null
  created_by?: number | null
  created_at?: string
  updated_at?: string | null
  creator_name?: string | null
  class_name?: string | null
  is_read: boolean
}

export interface NotificationListResponse {
  total: number
  unread_count: number
  data: NotificationItem[]
}

export interface NotificationCreateBody {
  title: string
  content: string | null
  priority: string
  is_pinned: boolean
  class_id: number | null
}

export interface NotificationUpdateBody {
  title?: string
  content?: string | null
  priority?: string
  is_pinned?: boolean
  class_id?: number | null
}

export type ScopeFilter = 'all' | 'school' | 'class'
export type ReadFilter = 'all' | 'unread' | 'read'

export interface NotificationFilters {
  scope: ScopeFilter
  read: ReadFilter
}

export type NotificationErrorKey = 'errorTitleRequired' | 'errorOwnClassRequired'

export type BuildNotificationResult<TBody> =
  | { ok: true; body: TBody }
  | { ok: false; errorKey: NotificationErrorKey }
