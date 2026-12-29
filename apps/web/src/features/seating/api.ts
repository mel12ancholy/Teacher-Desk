import { apiClient } from '@web/app/apiClient'
import type {
  ClassItem,
  ClearSeatingResponse,
  SeatingChartResponse,
  SeatingSaveRequest,
  StudentListResponse,
} from './types'

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listStudents(params: {
  class_id: number
  page_size: number
}): Promise<StudentListResponse> {
  return apiClient.get<StudentListResponse>('/students', { params })
}

export function getSeatingChart(
  classId: number,
  date?: string,
): Promise<SeatingChartResponse> {
  return apiClient.get<SeatingChartResponse>('/seating', {
    params: date ? { class_id: classId, date } : { class_id: classId },
  })
}

export function saveSeatingChart(data: SeatingSaveRequest): Promise<SeatingChartResponse> {
  return apiClient.post<SeatingChartResponse>('/seating/save', data)
}

export function getSeatingDates(classId: number): Promise<string[]> {
  return apiClient.get<string[]>('/seating/dates', { params: { class_id: classId } })
}

export function clearSeatingChart(classId: number): Promise<ClearSeatingResponse> {
  return apiClient.delete<ClearSeatingResponse>('/seating', {
    params: { class_id: classId },
  })
}
