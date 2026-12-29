import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  createClassSubject,
  createSubject,
  deleteClassSubject,
  deleteExamTypeFullScore,
  deleteSubject,
  extractErrorDetail,
  getClassSubjects,
  listClasses,
  listExamTypeFullScores,
  listSubjects,
  listTeachers,
  updateClassSubject,
  updateSubject,
  upsertExamTypeFullScore,
} from './api'

describe('subjects api serialization', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('calls standard subject CRUD endpoints without /api prefix and passes exact payloads', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 1 } as never)
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 1 } as never)
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' } as never)

    await listSubjects()
    expect(get).toHaveBeenCalledWith('/subjects')

    const createBody = { name: '物理', full_score: 100 }
    await createSubject(createBody)
    expect(post).toHaveBeenCalledWith('/subjects', createBody)

    const updateBody = { name: '物理实验', full_score: 120 }
    await updateSubject(3, updateBody)
    expect(put).toHaveBeenCalledWith('/subjects/3', updateBody)

    await deleteSubject(3)
    expect(del).toHaveBeenCalledWith('/subjects/3')
  })

  it('calls class-subject endpoints with exact path params and bodies', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 5 } as never)
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 5 } as never)
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' } as never)

    await getClassSubjects(2)
    expect(get).toHaveBeenCalledWith('/subjects/class/2')

    const createBody = {
      class_id: 2,
      subject_id: 7,
      teacher_id: 9,
      is_teaching: true,
      is_score_related: false,
    }
    await createClassSubject(createBody)
    expect(post).toHaveBeenCalledWith('/subjects/class', createBody)

    const updateBody = { teacher_id: null, is_teaching: false, is_score_related: true }
    await updateClassSubject(5, updateBody)
    expect(put).toHaveBeenCalledWith('/subjects/class/5', updateBody)

    await deleteClassSubject(5)
    expect(del).toHaveBeenCalledWith('/subjects/class/5')
  })

  it('serializes exam-type full-score list filter, upsert and delete', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 4 } as never)
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' } as never)

    await listExamTypeFullScores()
    expect(get).toHaveBeenCalledWith('/subjects/exam-type-full-scores')

    await listExamTypeFullScores(null)
    expect(get).toHaveBeenLastCalledWith('/subjects/exam-type-full-scores')

    await listExamTypeFullScores(6)
    expect(get).toHaveBeenLastCalledWith('/subjects/exam-type-full-scores', {
      params: { subject_id: 6 },
    })

    const body = { subject_id: 6, exam_type: '模拟考试', full_score: 150 }
    await upsertExamTypeFullScore(body)
    expect(post).toHaveBeenCalledWith('/subjects/exam-type-full-scores', body)

    await deleteExamTypeFullScore(12)
    expect(del).toHaveBeenCalledWith('/subjects/exam-type-full-scores/12')
  })

  it('loads classes and teachers with optional teacher query params', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)

    await listClasses()
    expect(get).toHaveBeenNthCalledWith(1, '/classes')

    await listTeachers()
    expect(get).toHaveBeenNthCalledWith(2, '/teachers')

    await listTeachers({ employment_status: '在职', keyword: '张' })
    expect(get).toHaveBeenNthCalledWith(3, '/teachers', {
      params: { employment_status: '在职', keyword: '张' },
    })
  })

  it('extracts string backend detail from axios-like errors and falls back otherwise', () => {
    expect(extractErrorDetail({ response: { data: { detail: '科目已存在' } } }, 'fallback')).toBe('科目已存在')
    expect(extractErrorDetail({ response: { data: { detail: '' } } }, 'fallback')).toBe('fallback')
    expect(extractErrorDetail({ response: { data: { detail: [{ msg: 'bad' }] } } }, 'fallback')).toBe('fallback')
    expect(extractErrorDetail(new Error('network down'), 'fallback')).toBe('fallback')
    expect(extractErrorDetail(null, 'fallback')).toBe('fallback')
  })
})
