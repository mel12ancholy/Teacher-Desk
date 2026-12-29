import { apiClient } from '@web/app/apiClient'
import type {
  ClassExamItem,
  ClassItem,
  ExamFullScoreMutationResponse,
  ExamReportData,
  ExamTypeFullScoreItem,
  GradeAverageItem,
  GradeAverageQuery,
  GradeAverageSaveBody,
  SemesterItem,
  StudentAnalysisData,
  StudentListResponse,
  SubjectItem,
  SubjectTrendData,
} from './types'

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function listSemesters(): Promise<SemesterItem[]> {
  return apiClient.get<SemesterItem[]>('/semesters')
}

export function listSubjects(): Promise<SubjectItem[]> {
  return apiClient.get<SubjectItem[]>('/subjects')
}

export function listExamTypeFullScores(
  params?: { subject_id?: number },
): Promise<ExamTypeFullScoreItem[]> {
  if (params === undefined) {
    return apiClient.get<ExamTypeFullScoreItem[]>('/subjects/exam-type-full-scores')
  }
  return apiClient.get<ExamTypeFullScoreItem[]>('/subjects/exam-type-full-scores', { params })
}

export function listStudents(params: {
  class_id: number
  page: number
  page_size: number
}): Promise<StudentListResponse> {
  return apiClient.get<StudentListResponse>('/students', { params })
}

export function getClassExams(params: {
  class_id: number
  semester?: string
}): Promise<ClassExamItem[]> {
  return apiClient.get<ClassExamItem[]>('/analytics/exams', { params })
}

export function getExamReport(params: {
  class_id: number
  semester: string
  exam_key: string
}): Promise<ExamReportData> {
  return apiClient.get<ExamReportData>('/analytics/exam-report', { params })
}

export function setExamFullScore(params: {
  class_id: number
  subject_id: number
  exam_type: string
  exam_date: string
  full_score: number
}): Promise<ExamFullScoreMutationResponse> {
  return apiClient.put<ExamFullScoreMutationResponse>('/analytics/exam-full-score', null, { params })
}

export function clearExamFullScore(params: {
  class_id: number
  subject_id: number
  exam_type: string
  exam_date: string
}): Promise<ExamFullScoreMutationResponse> {
  return apiClient.delete<ExamFullScoreMutationResponse>('/analytics/exam-full-score', { params })
}

export function getStudentAnalysis(
  studentId: number,
  params: { semester?: string },
): Promise<StudentAnalysisData> {
  return apiClient.get<StudentAnalysisData>(`/analytics/student/${studentId}`, { params })
}

export function getSubjectTrend(params: {
  class_id: number
  semesters: string
  subject_id: number
  student_ids: string
}): Promise<SubjectTrendData> {
  return apiClient.get<SubjectTrendData>('/analytics/subject-trend', { params })
}

export function serializeSubjectTrendParams(input: {
  classId: number
  semesters: string[] | string
  subjectId: number
  studentIds: number[]
}): {
  class_id: number
  semesters: string
  subject_id: number
  student_ids: string
} {
  return {
    class_id: input.classId,
    semesters: Array.isArray(input.semesters) ? input.semesters.join(',') : input.semesters,
    subject_id: input.subjectId,
    student_ids: input.studentIds.join(','),
  }
}

export function getGradeAverages(params: GradeAverageQuery): Promise<GradeAverageItem[]> {
  return apiClient.get<GradeAverageItem[]>('/scores/grade-averages', { params })
}

export function saveGradeAverages(body: GradeAverageSaveBody): Promise<unknown> {
  return apiClient.post('/scores/grade-averages', body)
}

export function deleteGradeAverage(avgId: number): Promise<unknown> {
  return apiClient.delete(`/scores/grade-averages/${avgId}`)
}
