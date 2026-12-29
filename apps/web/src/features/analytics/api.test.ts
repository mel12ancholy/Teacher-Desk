import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  clearExamFullScore,
  deleteGradeAverage,
  getClassExams,
  getExamReport,
  getGradeAverages,
  getStudentAnalysis,
  getSubjectTrend,
  listClasses,
  listExamTypeFullScores,
  listSemesters,
  listStudents,
  listSubjects,
  saveGradeAverages,
  serializeSubjectTrendParams,
  setExamFullScore,
} from './api'

describe('analytics api contracts', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let putSpy: MockInstance<typeof apiClient.put>
  let postSpy: MockInstance<typeof apiClient.post>
  let deleteSpy: MockInstance<typeof apiClient.delete>

  beforeEach(() => {
    getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([])
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({})
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({})
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('requests dictionaries and students with exact paths and params (no /api prefix)', async () => {
    await listClasses()
    expect(getSpy).toHaveBeenNthCalledWith(1, '/classes')

    await listSemesters()
    expect(getSpy).toHaveBeenNthCalledWith(2, '/semesters')

    await listSubjects()
    expect(getSpy).toHaveBeenNthCalledWith(3, '/subjects')

    await listExamTypeFullScores({ subject_id: 3 })
    expect(getSpy).toHaveBeenNthCalledWith(4, '/subjects/exam-type-full-scores', {
      params: { subject_id: 3 },
    })

    await listStudents({ class_id: 2, page: 1, page_size: 1000 })
    expect(getSpy).toHaveBeenNthCalledWith(5, '/students', {
      params: { class_id: 2, page: 1, page_size: 1000 },
    })
  })

  it('requests class exams and exam report with query params', async () => {
    await getClassExams({ class_id: 2, semester: '2026春季' })
    expect(getSpy).toHaveBeenCalledWith('/analytics/exams', {
      params: { class_id: 2, semester: '2026春季' },
    })

    await getExamReport({ class_id: 2, semester: '2026春季', exam_key: '期中考试|2026-11-20' })
    expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
      params: { class_id: 2, semester: '2026春季', exam_key: '期中考试|2026-11-20' },
    })
  })

  it('upserts exam full score via PUT with null body and query params (FastAPI Query contract)', async () => {
    putSpy.mockResolvedValueOnce({ message: 'ok', full_score: 150 })
    const res = await setExamFullScore({
      class_id: 1,
      subject_id: 4,
      exam_type: '期末考试',
      exam_date: '2027-01-15',
      full_score: 150,
    })
    expect(putSpy).toHaveBeenCalledWith(
      '/analytics/exam-full-score',
      null,
      {
        params: {
          class_id: 1,
          subject_id: 4,
          exam_type: '期末考试',
          exam_date: '2027-01-15',
          full_score: 150,
        },
      },
    )
    expect(res).toEqual({ message: 'ok', full_score: 150 })
  })

  it('clears exam full score via DELETE with query params so backend falls back to defaults', async () => {
    deleteSpy.mockResolvedValueOnce({ message: 'cleared', full_score: 120 })
    const res = await clearExamFullScore({
      class_id: 1,
      subject_id: 4,
      exam_type: '期末考试',
      exam_date: '2027-01-15',
    })
    expect(deleteSpy).toHaveBeenCalledWith('/analytics/exam-full-score', {
      params: { class_id: 1, subject_id: 4, exam_type: '期末考试', exam_date: '2027-01-15' },
    })
    expect(res.full_score).toBe(120)
  })

  it('requests student analysis and subject trend with backend-serialized multi params', async () => {
    await getStudentAnalysis(8, { semester: '2026春季' })
    expect(getSpy).toHaveBeenNthCalledWith(1, '/analytics/student/8', {
      params: { semester: '2026春季' },
    })

    await getSubjectTrend({
      class_id: 2,
      semesters: '2026春季',
      subject_id: 5,
      student_ids: '3,1,8',
    })
    expect(getSpy).toHaveBeenNthCalledWith(2, '/analytics/subject-trend', {
      params: { class_id: 2, semesters: '2026春季', subject_id: 5, student_ids: '3,1,8' },
    })
  })

  it('serializes subject trend multi-value params by comma-joining ids and semester names', () => {
    expect(
      serializeSubjectTrendParams({
        classId: 2,
        semesters: ['2026春季', '2025秋季'],
        subjectId: 5,
        studentIds: [10, 2, 7],
      }),
    ).toEqual({
      class_id: 2,
      semesters: '2026春季,2025秋季',
      subject_id: 5,
      student_ids: '10,2,7',
    })

    expect(
      serializeSubjectTrendParams({
        classId: 1,
        semesters: '2026春季',
        subjectId: 3,
        studentIds: [],
      }),
    ).toEqual({
      class_id: 1,
      semesters: '2026春季',
      subject_id: 3,
      student_ids: '',
    })
  })

  it('calls grade average REST endpoints directly without touching scores feature modules', async () => {
    const q = { semester: '2026春季', exam_type: '期中考试', exam_date: '2026-11-20' }
    await getGradeAverages(q)
    expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', { params: q })

    const body = { ...q, items: [{ subject_id: 1, avg_score: 86.5 }] }
    await saveGradeAverages(body)
    expect(postSpy).toHaveBeenCalledWith('/scores/grade-averages', body)

    await deleteGradeAverage(42)
    expect(deleteSpy).toHaveBeenCalledWith('/scores/grade-averages/42')
  })
})
