import { apiClient } from '@web/app/apiClient'
import type { LogFilters, LogQueryParams, LogStatsResponse, OperationLogListResponse } from './types'

export function buildLogQueryParams(
  filters: LogFilters,
  page: number,
  pageSize: number,
): LogQueryParams {
  const params: LogQueryParams = { page, page_size: pageSize }
  if (filters.action) params.action = filters.action
  if (filters.target_type) params.target_type = filters.target_type
  if (filters.start_date) params.start_date = filters.start_date
  if (filters.end_date) params.end_date = filters.end_date
  return params
}

export function listLogs(params: LogQueryParams): Promise<OperationLogListResponse> {
  return apiClient.get<OperationLogListResponse>('/logs', { params })
}

export function getLogStats(): Promise<LogStatsResponse> {
  return apiClient.get<LogStatsResponse>('/logs/stats/summary')
}

export function readLogErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: { data?: { detail?: unknown } | null } }).response
  const detail = response?.data && typeof response.data === 'object' ? response.data.detail : undefined
  if (typeof detail === 'string' && detail.trim().length > 0) return detail
  return null
}
