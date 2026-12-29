import { apiClient } from '@web/app/apiClient'
import type {
  AttendanceCreatePayload,
  AttendanceListParams,
  AttendanceListResponse,
  AttendanceRecord,
  AttendanceStats,
  AttendanceUpdatePayload,
  BatchAttendanceBody,
  BatchAttendanceResult,
  ClassBatchPayload,
  ClassItem,
  StatsQueryParams,
  StudentListResponse,
} from './types'

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listStudents(
  params: { page: number; page_size: number } = { page: 1, page_size: 1000 },
): Promise<StudentListResponse> {
  return apiClient.get<StudentListResponse>('/students', { params })
}

export function listAttendances(params: AttendanceListParams): Promise<AttendanceListResponse> {
  return apiClient.get<AttendanceListResponse>('/attendance', { params })
}

export function createAttendance(data: AttendanceCreatePayload): Promise<AttendanceRecord> {
  return apiClient.post<AttendanceRecord>('/attendance', data)
}

export function updateAttendance(id: number, data: AttendanceUpdatePayload): Promise<AttendanceRecord> {
  return apiClient.put<AttendanceRecord>(`/attendance/${id}`, data)
}

export function deleteAttendance(id: number): Promise<{ message?: string }> {
  return apiClient.delete<{ message?: string }>(`/attendance/${id}`)
}

export function getClassAttendanceStats(
  classId: number,
  params: StatsQueryParams,
): Promise<AttendanceStats> {
  return apiClient.get<AttendanceStats>(`/attendance/statistics/class/${classId}`, { params })
}

export function getStudentAttendanceStats(
  studentId: number,
  params: StatsQueryParams,
): Promise<AttendanceStats> {
  return apiClient.get<AttendanceStats>(`/attendance/statistics/student/${studentId}`, { params })
}

export function createAttendancesBatch(body: BatchAttendanceBody): Promise<BatchAttendanceResult> {
  return apiClient.post<BatchAttendanceResult>('/attendance/batch', body)
}

export function createClassAttendanceBatch(data: ClassBatchPayload): Promise<BatchAttendanceResult> {
  return apiClient.post<BatchAttendanceResult>('/attendance/class-batch', data)
}
