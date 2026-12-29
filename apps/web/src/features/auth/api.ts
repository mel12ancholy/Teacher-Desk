import { apiClient } from '@web/app/apiClient'
import type { SystemSettings, UserInfo } from '@web/app/authStore'

export interface ProfileUpdatePayload {
  real_name?: string
  phone?: string
  old_password?: string
  new_password?: string
}

export interface BingBackgroundResponse {
  url?: string
}

export const DEFAULT_BING_BACKGROUND_URL = 'https://www.bing.com/th?id=OHR.ZH-CN-8503073941_UHD.jpg'

export function getCurrentUser(): Promise<UserInfo> {
  return apiClient.get<UserInfo>('/auth/me')
}

export function updateProfile(payload: ProfileUpdatePayload): Promise<UserInfo> {
  return apiClient.put<UserInfo>('/auth/profile', payload)
}

export function getPublicSettings(): Promise<SystemSettings> {
  return apiClient.get<SystemSettings>('/settings/public')
}

export function getBingBackground(): Promise<BingBackgroundResponse> {
  return apiClient.get<BingBackgroundResponse>('/bing-background')
}

/**
 * Extracts user-safe error detail from AxiosError-like rejections:
 * returns only a non-empty string `response.data.detail`; otherwise returns null so callers
 * fall back to localized copy and never expose raw network/timeout Error.message strings.
 */
export function getErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: { data?: { detail?: unknown } | null } }).response
  const detail = response?.data && typeof response.data === 'object' ? response.data.detail : undefined
  if (typeof detail === 'string' && detail.trim().length > 0) return detail
  return null
}
