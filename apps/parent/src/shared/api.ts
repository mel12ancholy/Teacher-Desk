import { apiClient } from '@parent/app/apiClient'
import type {
  ParentHomeworkResponse,
  ParentNotificationsResponse,
  ParentPageParams,
  ParentScoresResponse,
  ParentScoreListParams,
  ParentStatsResponse,
  ParentStudentInfo,
  VerifyCodeResponse,
} from './types'

/** GET /api/parent/verify/{parent_code} */
export function verifyCode(code: string): Promise<VerifyCodeResponse> {
  return apiClient.get<VerifyCodeResponse>(`/parent/verify/${encodeURIComponent(code)}`)
}

/** GET /api/parent/student/{parent_code} */
export function getStudent(code: string): Promise<ParentStudentInfo> {
  return apiClient.get<ParentStudentInfo>(`/parent/student/${encodeURIComponent(code)}`)
}

/** GET /api/parent/scores/{parent_code} (backend query params: semester, page, page_size) */
export function getScores(
  code: string,
  params?: ParentScoreListParams,
): Promise<ParentScoresResponse> {
  return apiClient.get<ParentScoresResponse>(`/parent/scores/${encodeURIComponent(code)}`, {
    params,
  })
}

/** GET /api/parent/homework/{parent_code} */
export function getHomework(
  code: string,
  params?: ParentPageParams,
): Promise<ParentHomeworkResponse> {
  return apiClient.get<ParentHomeworkResponse>(`/parent/homework/${encodeURIComponent(code)}`, {
    params,
  })
}

/** GET /api/parent/notifications/{parent_code} */
export function getNotifications(
  code: string,
  params?: ParentPageParams,
): Promise<ParentNotificationsResponse> {
  return apiClient.get<ParentNotificationsResponse>(
    `/parent/notifications/${encodeURIComponent(code)}`,
    { params },
  )
}

/** GET /api/parent/stats/{parent_code} (optional query param: semester) */
export function getStats(
  code: string,
  params?: { semester?: string },
): Promise<ParentStatsResponse> {
  return apiClient.get<ParentStatsResponse>(`/parent/stats/${encodeURIComponent(code)}`, {
    params,
  })
}
