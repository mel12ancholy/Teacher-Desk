import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  createConductDetail,
  deleteConductDetail,
  getConductDetails,
  getConductSummary,
  listClasses,
  listSemesters,
  listStudents,
  updateConductDetail,
} from './api'

describe('conduct api.ts', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists classes, semesters and students from backend REST endpoints', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    await listClasses()
    expect(spy).toHaveBeenNthCalledWith(1, '/classes')
    await listSemesters()
    expect(spy).toHaveBeenNthCalledWith(2, '/semesters')
    await listStudents({ class_id: 2, page_size: 1000 })
    expect(spy).toHaveBeenNthCalledWith(3, '/students', {
      params: { class_id: 2, page_size: 1000 },
    })
  })

  it('serializes summary params with exact backend keys sort_by and order', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    await getConductSummary({ term_id: 3, class_id: 2, sort_by: 'score', order: 'desc' })
    expect(spy).toHaveBeenNthCalledWith(1, '/conduct/summary', {
      params: { term_id: 3, class_id: 2, sort_by: 'score', order: 'desc' },
    })

    await getConductSummary({ term_id: 4, sort_by: 'name', order: 'asc' })
    expect(spy).toHaveBeenNthCalledWith(2, '/conduct/summary', {
      params: { term_id: 4, sort_by: 'name', order: 'asc' },
    })
  })

  it('serializes detail list query omitting nullish class_id/student_id', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    await getConductDetails({ term_id: 3, class_id: 2, student_id: 9, order: 'desc' })
    expect(spy).toHaveBeenNthCalledWith(1, '/conduct/details', {
      params: { term_id: 3, class_id: 2, student_id: 9, order: 'desc' },
    })

    await getConductDetails({ term_id: 3, class_id: null, student_id: undefined, order: 'asc' })
    expect(spy).toHaveBeenNthCalledWith(2, '/conduct/details', {
      params: { term_id: 3, order: 'asc' },
    })
  })

  it('posts, puts and deletes conduct detail CRUD endpoints without /api prefix', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({} as never)
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({} as never)
    const delSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' } as never)

    const createBody = {
      student_id: 9,
      term_id: 3,
      score: 5,
      remark: '上课表现良好',
      record_time: '2026-12-29T08:00:00',
    }
    await createConductDetail(createBody)
    expect(postSpy).toHaveBeenCalledWith('/conduct/details', createBody)

    const updateBody = { score: -2, remark: '迟到', record_time: '2026-12-29T09:00:00' }
    await updateConductDetail(42, updateBody)
    expect(putSpy).toHaveBeenCalledWith('/conduct/details/42', updateBody)

    await deleteConductDetail(42)
    expect(delSpy).toHaveBeenCalledWith('/conduct/details/42')
  })
})
