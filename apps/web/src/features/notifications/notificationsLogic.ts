import type {
  BuildNotificationResult,
  NotificationCreateBody,
  NotificationFilters,
  NotificationItem,
  NotificationUpdateBody,
  PriorityMeta,
} from './types'

export const SCHOOL_WIDE_UPDATE_CLASS_SENTINEL = 0

const PRIORITY_META: Record<string, PriorityMeta> = {
  normal: { labelKey: 'priorityNormal', variant: 'secondary' },
  important: { labelKey: 'priorityImportant', variant: 'warning' },
  urgent: { labelKey: 'priorityUrgent', variant: 'destructive' },
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

export function getPriorityMeta(priority: string | null | undefined): PriorityMeta {
  if (typeof priority === 'string' && hasOwn(PRIORITY_META, priority)) {
    return PRIORITY_META[priority]
  }
  return { ...PRIORITY_META.normal }
}

export function canManageNotification(
  item: { created_by?: number | null },
  ctx: {
    isAdmin: boolean
    isStaff: boolean
    userId?: number | null
  },
): boolean {
  if (!ctx.isStaff) return false
  if (ctx.userId === null || ctx.userId === undefined) return false
  if (ctx.isAdmin) return true
  if (item.created_by === null || item.created_by === undefined) return false
  return item.created_by === ctx.userId
}

export function resolveOwnClassId(
  raw: number | string | null | undefined,
): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

export interface NotificationFormValues {
  title: string
  content: string
  priority: string
  is_pinned: boolean
  classId: number | null
}

function normalizePriority(value: string): string {
  return hasOwn(PRIORITY_META, value) ? value : 'normal'
}

export function buildNotificationCreatePayload(
  form: NotificationFormValues,
  ctx: { isAdmin: boolean; ownClassId: number | null },
): BuildNotificationResult<NotificationCreateBody> {
  const title = (form.title ?? '').trim()
  if (title === '') return { ok: false, errorKey: 'errorTitleRequired' }

  // Backend now enforces non-admin class_id == current_user.class_id on POST;
  // frontend still pins non-admin to ownClassId as defense in depth (never trust form classId).
  const classId = ctx.isAdmin ? (form.classId ?? null) : ctx.ownClassId
  if (!ctx.isAdmin && classId === null) {
    return { ok: false, errorKey: 'errorOwnClassRequired' }
  }

  return {
    ok: true,
    body: {
      title,
      content: form.content && form.content.trim() !== '' ? form.content : null,
      priority: normalizePriority(form.priority),
      is_pinned: Boolean(form.is_pinned),
      class_id: classId,
    },
  }
}

export function buildNotificationUpdatePayload(
  form: NotificationFormValues,
  ctx: { isAdmin: boolean; ownClassId: number | null },
): BuildNotificationResult<NotificationUpdateBody> {
  const title = (form.title ?? '').trim()
  if (title === '') return { ok: false, errorKey: 'errorTitleRequired' }

  let classId: number | null
  if (ctx.isAdmin) {
    classId =
      form.classId === null || form.classId === undefined
        ? SCHOOL_WIDE_UPDATE_CLASS_SENTINEL
        : form.classId
  } else {
    // Backend also enforces own-class scope when class_id is explicitly sent; ownClassId is defense in depth.
    classId = ctx.ownClassId
    if (classId === null) return { ok: false, errorKey: 'errorOwnClassRequired' }
  }

  return {
    ok: true,
    body: {
      title,
      // Backend skips null (`is not None`); '' clears existing content on PUT.
      content: form.content && form.content.trim() !== '' ? form.content : '',
      priority: normalizePriority(form.priority),
      is_pinned: Boolean(form.is_pinned),
      class_id: classId,
    },
  }
}

export function filterNotifications(
  items: readonly NotificationItem[],
  filters: NotificationFilters,
): NotificationItem[] {
  return items.filter((item) => {
    if (filters.scope === 'school' && item.class_id !== null && item.class_id !== undefined) {
      return false
    }
    if (filters.scope === 'class' && (item.class_id === null || item.class_id === undefined)) {
      return false
    }
    if (filters.read === 'unread' && item.is_read) return false
    if (filters.read === 'read' && !item.is_read) return false
    return true
  })
}
