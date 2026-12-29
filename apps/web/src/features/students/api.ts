import { apiClient } from '@web/app/apiClient'
import type {
  BatchGenerateCodesResponse,
  BatchImportStudentItem,
  ClassItem,
  GenerateParentCodeResponse,
  ImportResult,
  Student,
  StudentListParams,
  StudentListResponse,
  StudentPayload,
  StudentUpdatePayload,
} from './types'

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listStudents(params: StudentListParams): Promise<StudentListResponse> {
  return apiClient.get<StudentListResponse>('/students', { params })
}

export function getStudent(id: number): Promise<Student> {
  return apiClient.get<Student>(`/students/${id}`)
}

export function createStudent(data: StudentPayload): Promise<Student> {
  return apiClient.post<Student>('/students', data)
}

export function updateStudent(
  id: number,
  data: StudentUpdatePayload,
): Promise<Student> {
  return apiClient.put<Student>(`/students/${id}`, data)
}

export function deleteStudent(id: number): Promise<{ message?: string }> {
  return apiClient.delete<{ message?: string }>(`/students/${id}`)
}

export function batchCreateStudents(body: {
  students: BatchImportStudentItem[]
}): Promise<ImportResult> {
  return apiClient.post<ImportResult>('/students/batch', body)
}

export function generateParentCode(
  id: number,
): Promise<GenerateParentCodeResponse> {
  return apiClient.post<GenerateParentCodeResponse>(
    `/parent/students/${id}/generate-code`,
    {},
  )
}

export function batchGenerateParentCodes(
  ids: number[],
): Promise<BatchGenerateCodesResponse> {
  return apiClient.post<BatchGenerateCodesResponse>(
    '/parent/students/batch-generate-codes',
    ids,
  )
}

export function revokeParentCode(id: number): Promise<{ message?: string }> {
  return apiClient.delete<{ message?: string }>(
    `/parent/students/${id}/revoke-code`,
  )
}
