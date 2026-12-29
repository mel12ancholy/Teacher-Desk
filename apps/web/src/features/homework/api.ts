import { apiClient } from '@web/app/apiClient'
import type {
  ClassItem,
  HomeworkCreateBody,
  HomeworkItem,
  HomeworkListResponse,
  HomeworkUpdateBody,
  SubjectItem,
} from './types'

export function listHomeworks(params: {
  page: number
  page_size: number
  archived?: boolean | null
  class_id?: number | null
  subject_id?: number | null
}): Promise<HomeworkListResponse> {
  const query: Record<string, unknown> = {
    page: params.page,
    page_size: params.page_size,
  }
  if (params.archived !== null && params.archived !== undefined) {
    query.archived = params.archived
  }
  if (params.class_id !== null && params.class_id !== undefined) {
    query.class_id = params.class_id
  }
  if (params.subject_id !== null && params.subject_id !== undefined) {
    query.subject_id = params.subject_id
  }
  return apiClient.get<HomeworkListResponse>('/homeworks', { params: query })
}

export function getHomework(id: number): Promise<HomeworkItem> {
  return apiClient.get<HomeworkItem>(`/homeworks/${id}`)
}

export function createHomework(body: HomeworkCreateBody): Promise<HomeworkItem> {
  return apiClient.post<HomeworkItem>('/homeworks', body)
}

export function updateHomework(
  id: number,
  body: HomeworkUpdateBody,
): Promise<HomeworkItem> {
  return apiClient.put<HomeworkItem>(`/homeworks/${id}`, body)
}

export function archiveHomework(id: number, isArchived: boolean): Promise<HomeworkItem> {
  return apiClient.put<HomeworkItem>(`/homeworks/${id}/archive`, { is_archived: isArchived })
}

export function deleteHomework(id: number): Promise<{ message: string }> {
  return apiClient.delete<{ message: string }>(`/homeworks/${id}`)
}

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listSubjects(): Promise<SubjectItem[]> {
  return apiClient.get<SubjectItem[]>('/subjects')
}
