import { apiClient } from '@web/app/apiClient'
import type {
  BatchCountParams,
  BatchCountResponse,
  BatchImportRequest,
  BatchImportResponse,
  ClassItem,
  ClassSubjectItem,
  ExamFullScoreClearParams,
  ExamFullScoreMutationResponse,
  ExamFullScoreUpsertParams,
  ExamTypeFullScoreItem,
  GradeAverageEntry,
  GradeAverageSaveRequest,
  GradeAverageSaveResponse,
  MessageResponse,
  ScoreCreatePayload,
  ScoreListParams,
  ScoreListResponse,
  ScoreRecord,
  ScoreUpdatePayload,
  SemesterItem,
  StudentListResponse,
  StudentScoreItem,
  SubjectOption,
} from './types'

export function listScores(params: ScoreListParams): Promise<ScoreListResponse> {
  return apiClient.get<ScoreListResponse>('/scores', { params })
}

export function createScore(data: ScoreCreatePayload): Promise<ScoreRecord> {
  return apiClient.post<ScoreRecord>('/scores', data)
}

export function updateScore(
  id: number,
  data: ScoreUpdatePayload,
): Promise<ScoreRecord> {
  return apiClient.put<ScoreRecord>(`/scores/${id}`, data)
}

export function deleteScore(id: number): Promise<MessageResponse> {
  return apiClient.delete<MessageResponse>(`/scores/${id}`)
}

export function batchCreateScores(
  body: BatchImportRequest,
): Promise<BatchImportResponse> {
  return apiClient.post<BatchImportResponse>('/scores/batch', body)
}

export function batchCountScores(
  params: BatchCountParams,
): Promise<BatchCountResponse> {
  return apiClient.get<BatchCountResponse>('/scores/batch-count', { params })
}

export function batchDeleteScores(
  params: BatchCountParams,
): Promise<MessageResponse> {
  return apiClient.delete<MessageResponse>('/scores/batch-delete', { params })
}

export function listExamDates(params: {
  semester?: string
  exam_type?: string
}): Promise<string[]> {
  return apiClient.get<string[]>('/scores/exam-dates', { params })
}

export function listGradeAverages(params: {
  semester: string
  exam_type: string
  exam_date: string
}): Promise<GradeAverageEntry[]> {
  return apiClient.get<GradeAverageEntry[]>('/scores/grade-averages', { params })
}

export function saveGradeAverages(
  body: GradeAverageSaveRequest,
): Promise<GradeAverageSaveResponse> {
  return apiClient.post<GradeAverageSaveResponse>('/scores/grade-averages', body)
}

export function deleteGradeAverage(id: number): Promise<MessageResponse> {
  return apiClient.delete<MessageResponse>(`/scores/grade-averages/${id}`)
}

export function getStudentScores(
  studentId: number,
  params?: { semester?: string },
): Promise<StudentScoreItem[]> {
  return apiClient.get<StudentScoreItem[]>(`/scores/student/${studentId}`, { params })
}

// Exam session full-score endpoints live on analytics router (not scores router).
export function upsertExamFullScore(
  params: ExamFullScoreUpsertParams,
): Promise<ExamFullScoreMutationResponse> {
  return apiClient.put<ExamFullScoreMutationResponse>(
    '/analytics/exam-full-score',
    null,
    { params },
  )
}

export function clearExamFullScore(
  params: ExamFullScoreClearParams,
): Promise<ExamFullScoreMutationResponse> {
  return apiClient.delete<ExamFullScoreMutationResponse>(
    '/analytics/exam-full-score',
    { params },
  )
}

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listSubjects(): Promise<SubjectOption[]> {
  return apiClient.get<SubjectOption[]>('/subjects')
}

export function listClassSubjects(classId: number): Promise<ClassSubjectItem[]> {
  return apiClient.get<ClassSubjectItem[]>(`/subjects/class/${classId}`)
}

export function listExamTypeFullScores(): Promise<ExamTypeFullScoreItem[]> {
  return apiClient.get<ExamTypeFullScoreItem[]>('/subjects/exam-type-full-scores')
}

export function listSemesters(): Promise<SemesterItem[]> {
  return apiClient.get<SemesterItem[]>('/semesters')
}

export function listStudents(params: {
  page: number
  page_size: number
}): Promise<StudentListResponse> {
  return apiClient.get<StudentListResponse>('/students', { params })
}
