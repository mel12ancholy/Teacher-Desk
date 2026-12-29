import { apiClient } from '@web/app/apiClient'
import type {
  ClassItem,
  ConductDetail,
  ConductDetailCreateRequest,
  ConductDetailUpdateRequest,
  ConductDetailsQuery,
  ConductSummaryItem,
  ConductSummaryQuery,
  DeleteConductDetailResponse,
  SemesterItem,
  StudentListResponse,
} from './types'

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listSemesters(): Promise<SemesterItem[]> {
  return apiClient.get<SemesterItem[]>('/semesters')
}

export function listStudents(params: {
  class_id?: number | null
  page_size: number
}): Promise<StudentListResponse> {
  return apiClient.get<StudentListResponse>('/students', { params })
}

export function getConductSummary(query: ConductSummaryQuery): Promise<ConductSummaryItem[]> {
  const params: Record<string, unknown> = { term_id: query.term_id }
  if (query.class_id !== null && query.class_id !== undefined) params.class_id = query.class_id
  if (query.sort_by !== undefined) params.sort_by = query.sort_by
  if (query.order !== undefined) params.order = query.order
  return apiClient.get<ConductSummaryItem[]>('/conduct/summary', { params })
}

export function getConductDetails(query: ConductDetailsQuery): Promise<ConductDetail[]> {
  const params: Record<string, unknown> = { term_id: query.term_id }
  if (query.class_id !== null && query.class_id !== undefined) params.class_id = query.class_id
  if (query.student_id !== null && query.student_id !== undefined) {
    params.student_id = query.student_id
  }
  if (query.order !== undefined) params.order = query.order
  return apiClient.get<ConductDetail[]>('/conduct/details', { params })
}

export function createConductDetail(body: ConductDetailCreateRequest): Promise<ConductDetail> {
  return apiClient.post<ConductDetail>('/conduct/details', body)
}

export function updateConductDetail(
  id: number,
  body: ConductDetailUpdateRequest,
): Promise<ConductDetail> {
  return apiClient.put<ConductDetail>(`/conduct/details/${id}`, body)
}

export function deleteConductDetail(id: number): Promise<DeleteConductDetailResponse> {
  return apiClient.delete<DeleteConductDetailResponse>(`/conduct/details/${id}`)
}
