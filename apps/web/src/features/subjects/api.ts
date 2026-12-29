import { apiClient } from '@web/app/apiClient'
import type {
  ClassSubject,
  ClassSubjectCreatePayload,
  ClassSubjectUpdatePayload,
  ExamTypeFullScore,
  ExamTypeFullScorePayload,
  SchoolClass,
  Subject,
  SubjectPayload,
  Teacher,
  TeacherQuery,
} from './types'

export function listSubjects(): Promise<Subject[]> {
  return apiClient.get<Subject[]>('/subjects')
}

export function createSubject(body: SubjectPayload): Promise<Subject> {
  return apiClient.post<Subject>('/subjects', body)
}

export function updateSubject(id: number, body: SubjectPayload): Promise<Subject> {
  return apiClient.put<Subject>(`/subjects/${id}`, body)
}

export function deleteSubject(id: number): Promise<{ message: string }> {
  return apiClient.delete<{ message: string }>(`/subjects/${id}`)
}

export function getClassSubjects(classId: number | string): Promise<ClassSubject[]> {
  return apiClient.get<ClassSubject[]>(`/subjects/class/${classId}`)
}

export function createClassSubject(body: ClassSubjectCreatePayload): Promise<ClassSubject> {
  return apiClient.post<ClassSubject>('/subjects/class', body)
}

export function updateClassSubject(
  id: number,
  body: ClassSubjectUpdatePayload,
): Promise<ClassSubject> {
  return apiClient.put<ClassSubject>(`/subjects/class/${id}`, body)
}

export function deleteClassSubject(id: number): Promise<{ message: string }> {
  return apiClient.delete<{ message: string }>(`/subjects/class/${id}`)
}

export function listExamTypeFullScores(
  subjectId?: number | null,
): Promise<ExamTypeFullScore[]> {
  if (subjectId == null) {
    return apiClient.get<ExamTypeFullScore[]>('/subjects/exam-type-full-scores')
  }
  return apiClient.get<ExamTypeFullScore[]>('/subjects/exam-type-full-scores', {
    params: { subject_id: subjectId },
  })
}

export function upsertExamTypeFullScore(
  body: ExamTypeFullScorePayload,
): Promise<ExamTypeFullScore> {
  return apiClient.post<ExamTypeFullScore>('/subjects/exam-type-full-scores', body)
}

export function deleteExamTypeFullScore(id: number): Promise<{ message: string }> {
  return apiClient.delete<{ message: string }>(`/subjects/exam-type-full-scores/${id}`)
}

export function listClasses(): Promise<SchoolClass[]> {
  return apiClient.get<SchoolClass[]>('/classes')
}

export function listTeachers(params?: TeacherQuery): Promise<Teacher[]> {
  if (!params) {
    return apiClient.get<Teacher[]>('/teachers')
  }
  return apiClient.get<Teacher[]>('/teachers', { params })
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
