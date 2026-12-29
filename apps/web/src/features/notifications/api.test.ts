import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  createNotification,
  deleteNotification,
  getNotification,
  listClasses,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotification,
} from './api'

describe('notifications api serialization via shared apiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses apiClient without axios, raw fetch or nonexistent /unread-count endpoint', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/features/notifications/api.ts'),
      'utf-8',
    )
    expect(src.includes('axios')).toBe(false)
    expect(/fetch\s*\(/.test(src)).toBe(false)
    expect(src.includes('unread-count')).toBe(false)
  })

  it('lists notifications with only page and page_size and gets detail by id', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({} as never)
    await listNotifications({ page: 2, page_size: 50 })
    expect(getSpy).toHaveBeenLastCalledWith('/notifications', {
      params: { page: 2, page_size: 50 },
    })
    await getNotification(9)
    expect(getSpy).toHaveBeenLastCalledWith('/notifications/9')
    await listClasses()
    expect(getSpy).toHaveBeenLastCalledWith('/classes')
  })

  it('posts create, puts update, deletes and marks read endpoints without axios wrapper', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({} as never)
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({} as never)
    const delSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({} as never)

    const createBody = { title: '通知', content: '正文', priority: 'normal', is_pinned: false, class_id: 1 }
    await createNotification(createBody)
    expect(postSpy).toHaveBeenLastCalledWith('/notifications', createBody)

    const updateBody = { title: '通知2', content: null, priority: 'urgent', is_pinned: true, class_id: 0 }
    await updateNotification(4, updateBody)
    expect(putSpy).toHaveBeenLastCalledWith('/notifications/4', updateBody)

    await markNotificationRead(4)
    expect(postSpy).toHaveBeenLastCalledWith('/notifications/4/read')

    await markAllNotificationsRead()
    expect(postSpy).toHaveBeenLastCalledWith('/notifications/mark-all-read')

    await deleteNotification(4)
    expect(delSpy).toHaveBeenLastCalledWith('/notifications/4')
  })
})
