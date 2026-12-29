import { apiClient } from '@web/app/apiClient'
import type {
  ClassItem,
  PointAddRequest,
  PointExchangeListResponse,
  PointExchangeRequest,
  PointItem,
  PointItemCreateBody,
  PointItemUpdateBody,
  PointRankingItem,
  PointRecordListResponse,
  PointRule,
  PointRuleCreateBody,
  PointRuleUpdateBody,
  PointStats,
  StudentListResponse,
  StudentPointAccount,
} from './types'

export function getPointStats(): Promise<PointStats> {
  return apiClient.get<PointStats>('/points/stats')
}

export function getPointRanking(params: {
  class_id?: number | null
  limit: number
}): Promise<PointRankingItem[]> {
  const query: Record<string, unknown> = { limit: params.limit }
  if (params.class_id !== null && params.class_id !== undefined) {
    query.class_id = params.class_id
  }
  return apiClient.get<PointRankingItem[]>('/points/ranking', { params: query })
}

export function getPointRules(category?: string | null): Promise<PointRule[]> {
  const query: Record<string, unknown> = {}
  if (category) query.category = category
  return apiClient.get<PointRule[]>('/points/rules', { params: query })
}

export function createPointRule(body: PointRuleCreateBody): Promise<PointRule> {
  return apiClient.post<PointRule>('/points/rules', body)
}

export function updatePointRule(id: number, body: PointRuleUpdateBody): Promise<PointRule> {
  return apiClient.put<PointRule>(`/points/rules/${id}`, body)
}

export function getPointItems(itemType?: string | null): Promise<PointItem[]> {
  const query: Record<string, unknown> = {}
  if (itemType) query.item_type = itemType
  return apiClient.get<PointItem[]>('/points/items', { params: query })
}

export function createPointItem(body: PointItemCreateBody): Promise<PointItem> {
  return apiClient.post<PointItem>('/points/items', body)
}

export function updatePointItem(id: number, body: PointItemUpdateBody): Promise<PointItem> {
  return apiClient.put<PointItem>(`/points/items/${id}`, body)
}

export function addStudentPoints(
  studentId: number,
  body: PointAddRequest,
): Promise<{ message: string; current_points: number }> {
  return apiClient.post<{ message: string; current_points: number }>(
    `/points/students/${studentId}/add`,
    body,
  )
}

export function exchangePointItem(
  body: PointExchangeRequest,
): Promise<{ message: string; exchange_id: number }> {
  return apiClient.post<{ message: string; exchange_id: number }>('/points/exchange', body)
}

export function getPointExchanges(params: {
  status?: string | null
  page: number
  page_size: number
}): Promise<PointExchangeListResponse> {
  const query: Record<string, unknown> = { page: params.page, page_size: params.page_size }
  if (params.status) query.status = params.status
  return apiClient.get<PointExchangeListResponse>('/points/exchanges', { params: query })
}

export function completePointExchange(
  id: number,
  remark?: string,
): Promise<{ message: string }> {
  if (remark && remark.trim() !== '') {
    return apiClient.put<{ message: string }>(
      `/points/exchanges/${id}/complete`,
      undefined,
      { params: { remark: remark.trim() } },
    )
  }
  return apiClient.put<{ message: string }>(`/points/exchanges/${id}/complete`)
}

export function getStudentPointAccount(studentId: number): Promise<StudentPointAccount> {
  return apiClient.get<StudentPointAccount>(`/points/students/${studentId}`)
}

export function getStudentPointRecords(
  studentId: number,
  params: { page: number; page_size: number },
): Promise<PointRecordListResponse> {
  return apiClient.get<PointRecordListResponse>(`/points/records/${studentId}`, {
    params: { page: params.page, page_size: params.page_size },
  })
}

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listStudents(params?: {
  page_size?: number
  class_id?: number | null
}): Promise<StudentListResponse> {
  const query: Record<string, unknown> = { page_size: params?.page_size ?? 1000 }
  if (params?.class_id !== null && params?.class_id !== undefined) {
    query.class_id = params.class_id
  }
  return apiClient.get<StudentListResponse>('/students', { params: query })
}
