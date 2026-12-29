import { apiClient } from '@web/app/apiClient'
import type {
  ClassItem,
  NotificationCreateBody,
  NotificationItem,
  NotificationListResponse,
  NotificationUpdateBody,
} from './types'

// Unread total is read from the list response `unread_count` field. Backend exposes
// no standalone unread counter route, so only page and page_size are sent here.
export function listNotifications(params: {
  page: number
  page_size: number
}): Promise<NotificationListResponse> {
  return apiClient.get<NotificationListResponse>('/notifications', {
    params: { page: params.page, page_size: params.page_size },
  })
}

export function getNotification(id: number): Promise<NotificationItem> {
  return apiClient.get<NotificationItem>(`/notifications/${id}`)
}

export function createNotification(
  body: NotificationCreateBody,
): Promise<NotificationItem> {
  return apiClient.post<NotificationItem>('/notifications', body)
}

export function updateNotification(
  id: number,
  body: NotificationUpdateBody,
): Promise<NotificationItem> {
  return apiClient.put<NotificationItem>(`/notifications/${id}`, body)
}

export function markNotificationRead(id: number): Promise<{ message: string }> {
  return apiClient.post<{ message: string }>(`/notifications/${id}/read`)
}

export function markAllNotificationsRead(): Promise<{
  message: string
  marked_count: number
}> {
  return apiClient.post<{ message: string; marked_count: number }>(
    '/notifications/mark-all-read',
  )
}

export function deleteNotification(id: number): Promise<{ message: string }> {
  return apiClient.delete<{ message: string }>(`/notifications/${id}`)
}

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}
