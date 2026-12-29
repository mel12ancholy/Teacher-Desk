import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  batchCountScores,
  batchCreateScores,
  batchDeleteScores,
  clearExamFullScore,
  createScore,
  deleteGradeAverage,
  deleteScore,
  getStudentScores,
  listClassSubjects,
  listClasses,
  listExamDates,
  listExamTypeFullScores,
  listGradeAverages,
  listScores,
  listSemesters,
  listStudents,
  listSubjects,
  saveGradeAverages,
  updateScore,
  upsertExamFullScore,
} from './api'

describe('scores api serialization (verified against backend routers)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists scores with GET /scores and exact query params (no /api prefix, no extra keys)', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ total: 0, data: [] })
    const params = {
      class_id: 3,
      subject_id: 7,
      student_id: 11,
      semester: '2026-2',
      exam_type: '期中考试',
      page: 2,
      page_size: 20,
    }
    await listScores(params)
    expect(getSpy).toHaveBeenCalledWith('/scores', { params })

    await listScores({
      class_id: undefined,
      subject_id: undefined,
      student_id: undefined,
      semester: undefined,
      exam_type: undefined,
      page: 1,
      page_size: 20,
    })
    expect(getSpy).toHaveBeenLastCalledWith('/scores', {
      params: {
        class_id: undefined,
        subject_id: undefined,
        student_id: undefined,
        semester: undefined,
        exam_type: undefined,
        page: 1,
        page_size: 20,
      },
    })
  })

  it('creates score via POST /scores with full ScoreCreate body', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 1 })
    const body = {
      student_id: 4,
      subject_id: 2,
      class_id: 3,
      semester: '2026-2',
      exam_type: '月考',
      score: 88.5,
      exam_date: '2026-10-15',
    }
    await createScore(body)
    expect(postSpy).toHaveBeenCalledWith('/scores', body)
  })

  it('updates score via PUT /scores/:id with legacy 5-field body (no class_id/student_id)', async () => {
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 9 })
    const body = {
      subject_id: 2,
      score: 90,
      exam_type: '期末考试',
      exam_date: '2026-12-30',
      semester: '2026-2',
    }
    await updateScore(9, body)
    expect(putSpy).toHaveBeenCalledWith('/scores/9', body)
  })

  it('deletes single score via DELETE /scores/:id', async () => {
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: '成绩删除成功' })
    await deleteScore(15)
    expect(deleteSpy).toHaveBeenCalledWith('/scores/15')
  })

  it('batch import posts { scores } to /scores/batch', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: 1, failed: 0, errors: [] })
    const body = {
      scores: [
        {
          student_no: '001',
          class_id: 1,
          subject_id: 5,
          score: 92,
          exam_type: '期中考试',
          exam_date: null,
          semester: '2026-1',
        },
      ],
    }
    await batchCreateScores(body)
    expect(postSpy).toHaveBeenCalledWith('/scores/batch', body)
  })

  it('batchCount and batchDelete pass class_id + optional conditions as query params', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ count: 4 })
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok', deleted: 4 })
    const params = {
      class_id: 2,
      semester: '2026-1',
      subject_id: undefined,
      exam_type: '月考',
      exam_date: '2026-10-01',
    }
    await batchCountScores(params)
    expect(getSpy).toHaveBeenCalledWith('/scores/batch-count', { params })

    await batchDeleteScores(params)
    expect(deleteSpy).toHaveBeenCalledWith('/scores/batch-delete', { params })
  })

  it('lists exam dates via GET /scores/exam-dates (registered before parameterized routes)', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue(['2026-10-15'])
    await listExamDates({ semester: '2026-2', exam_type: '期中考试' })
    expect(getSpy).toHaveBeenCalledWith('/scores/exam-dates', {
      params: { semester: '2026-2', exam_type: '期中考试' },
    })
  })

  it('grade averages GET / POST / DELETE use exact routes and shapes', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([])
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ message: 'ok', saved: 1 })
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' })

    await listGradeAverages({ semester: '2026-2', exam_type: '期中考试', exam_date: '2026-10-15' })
    expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
      params: { semester: '2026-2', exam_type: '期中考试', exam_date: '2026-10-15' },
    })

    const body = {
      semester: '2026-2',
      exam_type: '期中考试',
      exam_date: '2026-10-15',
      items: [{ subject_id: 1, avg_score: 76.5 }],
    }
    await saveGradeAverages(body)
    expect(postSpy).toHaveBeenCalledWith('/scores/grade-averages', body)

    await deleteGradeAverage(44)
    expect(deleteSpy).toHaveBeenCalledWith('/scores/grade-averages/44')
  })

  it('getStudentScores uses GET /scores/student/:id (never GET /scores/:id which does not exist)', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([])
    await getStudentScores(8, { semester: '2026-2' })
    expect(getSpy).toHaveBeenCalledWith('/scores/student/8', { params: { semester: '2026-2' } })
  })

  it('exam full-score endpoints match analytics router query contract (PUT with null body + query params)', async () => {
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ message: 'ok', full_score: 150 })
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok', full_score: 100 })

    const params = {
      class_id: 1,
      subject_id: 2,
      exam_type: '模拟考试',
      exam_date: '2026-11-01',
      full_score: 150,
    }
    await upsertExamFullScore(params)
    expect(putSpy).toHaveBeenCalledWith('/analytics/exam-full-score', null, { params })

    const clearParams = { class_id: 1, subject_id: 2, exam_type: '模拟考试', exam_date: '2026-11-01' }
    await clearExamFullScore(clearParams)
    expect(deleteSpy).toHaveBeenCalledWith('/analytics/exam-full-score', { params: clearParams })
  })

  it('dictionary/supporting endpoints hit exact class/subject/semester/student routes', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([])
    await listClasses()
    expect(getSpy).toHaveBeenCalledWith('/classes')

    await listSubjects()
    expect(getSpy).toHaveBeenCalledWith('/subjects')

    await listClassSubjects(12)
    expect(getSpy).toHaveBeenCalledWith('/subjects/class/12')

    await listExamTypeFullScores()
    expect(getSpy).toHaveBeenCalledWith('/subjects/exam-type-full-scores')

    await listSemesters()
    expect(getSpy).toHaveBeenCalledWith('/semesters')

    await listStudents({ page: 1, page_size: 1000 })
    expect(getSpy).toHaveBeenCalledWith('/students', { params: { page: 1, page_size: 1000 } })
  })
})
