import { apiClient } from '@web/app/apiClient'
import type {
  SubjectOption,
  Teacher,
  TeacherPayload,
  TeacherQueryParams,
} from './types'

export function listTeachers(params: TeacherQueryParams = {}): Promise<Teacher[]> {
  return apiClient.get<Teacher[]>('/teachers', { params })
}

export function getTeacher(id: number): Promise<Teacher> {
  return apiClient.get<Teacher>(`/teachers/${id}`)
}

export function createTeacher(data: TeacherPayload): Promise<Teacher> {
  return apiClient.post<Teacher>('/teachers', data)
}

export function updateTeacher(
  id: number,
  data: Partial<TeacherPayload>,
): Promise<Teacher> {
  return apiClient.put<Teacher>(`/teachers/${id}`, data)
}

export function deleteTeacher(id: number): Promise<{ message?: string }> {
  return apiClient.delete<{ message?: string }>(`/teachers/${id}`)
}

export function listSubjects(): Promise<SubjectOption[]> {
  return apiClient.get<SubjectOption[]>('/subjects')
}
