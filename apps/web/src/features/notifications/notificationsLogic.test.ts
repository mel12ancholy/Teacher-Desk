import { describe, expect, it } from 'vitest'
import {
  SCHOOL_WIDE_UPDATE_CLASS_SENTINEL,
  buildNotificationCreatePayload,
  buildNotificationUpdatePayload,
  canManageNotification,
  filterNotifications,
  getPriorityMeta,
  resolveOwnClassId,
} from './notificationsLogic'
import type { NotificationItem } from './types'

function makeItem(id: number, partial: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id,
    title: `N${id}`,
    content: 'body',
    priority: 'normal',
    is_pinned: false,
    class_id: null,
    created_by: 1,
    created_at: '2026-12-20T08:00:00',
    updated_at: '2026-12-20T08:00:00',
    creator_name: 'T',
    class_name: null,
    is_read: false,
    ...partial,
  }
}

describe('notificationsLogic pure helpers', () => {
  it('maps priority values and falls back to normal meta without leaking keys', () => {
    expect(getPriorityMeta('normal')).toEqual({ labelKey: 'priorityNormal', variant: 'secondary' })
    expect(getPriorityMeta('important')).toEqual({ labelKey: 'priorityImportant', variant: 'warning' })
    expect(getPriorityMeta('urgent')).toEqual({ labelKey: 'priorityUrgent', variant: 'destructive' })
    expect(getPriorityMeta('toString')).toEqual(getPriorityMeta('normal'))
    expect(getPriorityMeta('unknown')).toEqual(getPriorityMeta('normal'))
    expect(getPriorityMeta(null)).toEqual(getPriorityMeta('normal'))
  })

  it('checks canManageNotification: creator only, admin unrestricted, safe before userInfo loads', () => {
    const own = { created_by: 2 }
    expect(canManageNotification(own, { isAdmin: false, isStaff: true, userId: 2 })).toBe(true)
    expect(canManageNotification(own, { isAdmin: false, isStaff: true, userId: 99 })).toBe(false)
    expect(canManageNotification(own, { isAdmin: false, isStaff: true, userId: undefined })).toBe(false)
    expect(canManageNotification(own, { isAdmin: false, isStaff: true, userId: null })).toBe(false)
    expect(canManageNotification(own, { isAdmin: true, isStaff: true, userId: 99 })).toBe(true)
    expect(canManageNotification(own, { isAdmin: false, isStaff: false, userId: 2 })).toBe(false)
  })

  it('resolves positive ownClassId and rejects zero/negative/nullish values', () => {
    expect(resolveOwnClassId(3)).toBe(3)
    expect(resolveOwnClassId('4')).toBe(4)
    expect(resolveOwnClassId(0)).toBeNull()
    expect(resolveOwnClassId(-1)).toBeNull()
    expect(resolveOwnClassId(null)).toBeNull()
    expect(resolveOwnClassId(undefined)).toBeNull()
  })

  it('forces own class_id on non-admin create even if form classId is tampered to null or another class', () => {
    const form = { title: '  班会通知  ', content: '第一行\n第二行', priority: 'important', is_pinned: true, classId: null }
    expect(buildNotificationCreatePayload(form, { isAdmin: false, ownClassId: 7 })).toEqual({
      ok: true,
      body: {
        title: '班会通知',
        content: '第一行\n第二行',
        priority: 'important',
        is_pinned: true,
        class_id: 7,
      },
    })
    const tampered = buildNotificationCreatePayload({ ...form, classId: 999 }, { isAdmin: false, ownClassId: 7 })
    expect(tampered.ok && tampered.body.class_id).toBe(7)

    expect(buildNotificationCreatePayload(form, { isAdmin: false, ownClassId: null })).toEqual({
      ok: false,
      errorKey: 'errorOwnClassRequired',
    })
    expect(
      buildNotificationCreatePayload({ ...form, title: '  ' }, { isAdmin: false, ownClassId: 7 }),
    ).toEqual({ ok: false, errorKey: 'errorTitleRequired' })

    expect(
      buildNotificationCreatePayload(
        { title: '全校', content: '', priority: 'weird', is_pinned: false, classId: null },
        { isAdmin: true, ownClassId: null },
      ),
    ).toEqual({
      ok: true,
      body: { title: '全校', content: null, priority: 'normal', is_pinned: false, class_id: null },
    })
  })

  it('uses class_id=0 sentinel on update when admin targets school-wide and forces ownClassId for non-admin', () => {
    expect(SCHOOL_WIDE_UPDATE_CLASS_SENTINEL).toBe(0)
    const schoolForm = { title: '全校通知', content: '内容', priority: 'normal', is_pinned: false, classId: null }
    expect(buildNotificationUpdatePayload(schoolForm, { isAdmin: true, ownClassId: null })).toEqual({
      ok: true,
      body: { title: '全校通知', content: '内容', priority: 'normal', is_pinned: false, class_id: 0 },
    })
    expect(
      buildNotificationUpdatePayload({ ...schoolForm, classId: 3 }, { isAdmin: true, ownClassId: null }),
    ).toMatchObject({ ok: true, body: { class_id: 3 } })
    expect(
      buildNotificationUpdatePayload(schoolForm, { isAdmin: false, ownClassId: 5 }),
    ).toMatchObject({ ok: true, body: { class_id: 5 } })
  })

  it('serializes empty content as "" on update (clearable) and null on create', () => {
    const form = { title: '标题', content: '', priority: 'normal', is_pinned: false, classId: null }
    const updated = buildNotificationUpdatePayload(form, { isAdmin: true, ownClassId: null })
    expect(updated.ok && updated.body.content).toBe('')
    const updatedWhitespace = buildNotificationUpdatePayload(
      { ...form, content: '   ' },
      { isAdmin: true, ownClassId: null },
    )
    expect(updatedWhitespace.ok && updatedWhitespace.body.content).toBe('')

    const created = buildNotificationCreatePayload(form, { isAdmin: true, ownClassId: null })
    expect(created.ok && created.body.content).toBeNull()
  })

  it('filters scope and read state client-side while preserving server order', () => {
    const items = [
      makeItem(1, { class_id: null, is_read: false, is_pinned: true }),
      makeItem(2, { class_id: 1, is_read: true }),
      makeItem(3, { class_id: 2, is_read: false }),
    ]
    expect(filterNotifications(items, { scope: 'all', read: 'all' }).map((i) => i.id)).toEqual([1, 2, 3])
    expect(filterNotifications(items, { scope: 'school', read: 'all' }).map((i) => i.id)).toEqual([1])
    expect(filterNotifications(items, { scope: 'class', read: 'all' }).map((i) => i.id)).toEqual([2, 3])
    expect(filterNotifications(items, { scope: 'all', read: 'unread' }).map((i) => i.id)).toEqual([1, 3])
    expect(filterNotifications(items, { scope: 'class', read: 'read' }).map((i) => i.id)).toEqual([2])
  })
})
