import { apiClient } from '@web/app/apiClient'
import type { ClassItem, ClassPayload } from './types'

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function getClass(id: number): Promise<ClassItem> {
  return apiClient.get<ClassItem>(`/classes/${id}`)
}

export function createClass(data: ClassPayload): Promise<ClassItem> {
  return apiClient.post<ClassItem>('/classes', data)
}

export function updateClass(id: number, data: ClassPayload): Promise<ClassItem> {
  return apiClient.put<ClassItem>(`/classes/${id}`, data)
}

export function deleteClass(id: number): Promise<{ message?: string }> {
  return apiClient.delete<{ message?: string }>(`/classes/${id}`)
}
