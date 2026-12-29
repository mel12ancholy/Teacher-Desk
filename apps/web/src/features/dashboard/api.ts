import { apiClient } from '@web/app/apiClient'
import type {
  ClassExamItem,
  ClassItem,
  ConductSummaryItem,
  DashboardStats,
  ExamReportSummaryData,
  HomeworkListResponse,
  SemesterItem,
} from './types'

export function listSemesters(): Promise<SemesterItem[]> {
  return apiClient.get<SemesterItem[]>('/semesters')
}

export function listClasses(): Promise<ClassItem[]> {
  return apiClient.get<ClassItem[]>('/classes')
}

export function getDashboardStats(params: { semester?: string }): Promise<DashboardStats> {
  return apiClient.get<DashboardStats>('/dashboard/stats', { params })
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
}): Promise<ExamReportSummaryData> {
  return apiClient.get<ExamReportSummaryData>('/analytics/exam-report', { params })
}

export function getConductSummary(params: { term_id: number }): Promise<ConductSummaryItem[]> {
  return apiClient.get<ConductSummaryItem[]>('/conduct/summary', { params })
}

export function listRecentHomeworks(params: {
  archived: boolean
  page: number
  page_size: number
}): Promise<HomeworkListResponse> {
  return apiClient.get<HomeworkListResponse>('/homeworks', { params })
}
