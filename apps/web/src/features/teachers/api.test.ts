import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  createTeacher,
  deleteTeacher,
  getTeacher,
  listSubjects,
  listTeachers,
  updateTeacher,
} from './api'

describe('teachers api serialization', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists teachers with empty params object when unfiltered', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([])
    await listTeachers({})
    expect(getSpy).toHaveBeenCalledWith('/teachers', { params: {} })
  })

  it('passes employment_status protocol value and keyword query params', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([])
    await listTeachers({ employment_status: '离职', keyword: '数学' })
    expect(getSpy).toHaveBeenCalledWith('/teachers', {
      params: { employment_status: '离职', keyword: '数学' },
    })
  })

  it('lists standard subjects for course select via /subjects', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([{ id: 1, name: '数学' }])
    await listSubjects()
    expect(getSpy).toHaveBeenCalledWith('/subjects')
  })

  it('creates teacher with exact body fields and protocol employment_status', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 2 })
    await createTeacher({
      teacher_name: '王老师',
      course: '数学',
      phone: '13800000000',
      employment_status: '在职',
    })
    expect(postSpy).toHaveBeenCalledWith('/teachers', {
      teacher_name: '王老师',
      course: '数学',
      phone: '13800000000',
      employment_status: '在职',
    })
  })

  it('updates teacher status with exact employment_status param', async () => {
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 5 })
    await updateTeacher(5, { employment_status: '离职' })
    expect(putSpy).toHaveBeenCalledWith('/teachers/5', { employment_status: '离职' })
  })

  it('updates full teacher fields via PUT /teachers/:id', async () => {
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 5 })
    const payload = {
      teacher_name: '李老师',
      course: '语文',
      phone: '13900000000',
      employment_status: '在职',
    }
    await updateTeacher(5, payload)
    expect(putSpy).toHaveBeenCalledWith('/teachers/5', payload)
  })

  it('gets and deletes teacher by id and propagates 400 referenced error', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ id: 5 })
    await getTeacher(5)
    expect(getSpy).toHaveBeenCalledWith('/teachers/5')

    const err = {
      response: {
        status: 400,
        data: { detail: '该教师已被 2 条班级科目配置引用，请先在科目管理中取消关联，或将教师改为离职状态' },
      },
    }
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockRejectedValue(err)
    await expect(deleteTeacher(5)).rejects.toBe(err)
    expect(deleteSpy).toHaveBeenCalledWith('/teachers/5')
  })
})
