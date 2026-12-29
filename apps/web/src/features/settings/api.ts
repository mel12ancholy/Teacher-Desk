import { apiClient } from '@web/app/apiClient'

export interface SystemSettingRow {
  id: number
  setting_key: string
  setting_value: string | null
  description?: string | null
  created_at?: string
  updated_at?: string
}

export interface PublicSystemSettings {
  system_name?: string
  login_background?: string
  system_logo?: string
  system_intro?: string
  copyright?: string
  use_bing_background?: boolean
}

export interface BatchUpdateSettingsResponse {
  message: string
  /** Backend upsert returns written setting keys; frontend still filters unknown/malformed values defensively. */
  updated?: string[]
}

export function getAllSettings(): Promise<SystemSettingRow[]> {
  return apiClient.get<SystemSettingRow[]>('/settings/all')
}

export function getPublicSettings(): Promise<PublicSystemSettings> {
  return apiClient.get<PublicSystemSettings>('/settings/public')
}

export function getBingBackground(): Promise<{ url: string }> {
  return apiClient.get<{ url: string }>('/bing-background')
}

export function batchUpdateSettings(
  payload: Record<string, string>,
): Promise<BatchUpdateSettingsResponse> {
  return apiClient.post<BatchUpdateSettingsResponse>('/settings/batch-update', payload)
}

export function extractErrorDetail(error: unknown, fallback: string): string {
  if (error !== null && typeof error === 'object') {
    const response = (error as { response?: { data?: unknown } | null }).response
    const data = response?.data
    if (data !== null && typeof data === 'object') {
      const detail = (data as { detail?: unknown }).detail
      if (typeof detail === 'string' && detail.length > 0) {
        return detail
      }
    }
  }
  return fallback
}
