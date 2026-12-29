import { apiClient } from '@web/app/apiClient'
import type { Semester, SemesterInitResponse, SemesterPayload } from './types'

export function listSemesters(): Promise<Semester[]> {
  return apiClient.get<Semester[]>('/semesters')
}

export function createSemester(body: SemesterPayload): Promise<Semester> {
  return apiClient.post<Semester>('/semesters', body)
}

export function updateSemester(id: number, body: SemesterPayload): Promise<Semester> {
  return apiClient.put<Semester>(`/semesters/${id}`, body)
}

export function deleteSemester(id: number): Promise<{ message: string }> {
  return apiClient.delete<{ message: string }>(`/semesters/${id}`)
}

export function initSemesters(): Promise<SemesterInitResponse> {
  return apiClient.post<SemesterInitResponse>('/semesters/init')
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
