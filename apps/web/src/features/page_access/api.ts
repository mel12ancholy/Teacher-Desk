import { apiClient } from '@web/app/apiClient'
import type { PageAccessBatchUpdate, PageAccessConfigItem } from './types'

export function getPageAccessConfigs(): Promise<PageAccessConfigItem[]> {
  return apiClient.get<PageAccessConfigItem[]>('/page-access')
}

export function batchUpdatePageAccess(
  payload: PageAccessBatchUpdate,
): Promise<PageAccessConfigItem[]> {
  return apiClient.put<PageAccessConfigItem[]>('/page-access', payload)
}
