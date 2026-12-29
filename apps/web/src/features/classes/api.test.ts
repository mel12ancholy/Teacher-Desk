import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import { createClass, deleteClass, getClass, listClasses, updateClass } from './api'

describe('classes api serialization', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists classes via GET /classes without /api prefix', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([{ id: 1, name: '高一(1)班', grade: 1 }])
    const result = await listClasses()
    expect(getSpy).toHaveBeenCalledWith('/classes')
    expect(result).toEqual([{ id: 1, name: '高一(1)班', grade: 1 }])
  })

  it('gets one class by id', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ id: 7, name: '高二(1)班', grade: 2 })
    await getClass(7)
    expect(getSpy).toHaveBeenCalledWith('/classes/7')
  })

  it('creates class with exact name and grade body', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 9 })
    const payload = { name: '高一(3)班', grade: 1 }
    await createClass(payload)
    expect(postSpy).toHaveBeenCalledWith('/classes', { name: '高一(3)班', grade: 1 })
  })

  it('updates class with exact name and grade body', async () => {
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 3 })
    await updateClass(3, { name: '高二(2)班', grade: 2 })
    expect(putSpy).toHaveBeenCalledWith('/classes/3', { name: '高二(2)班', grade: 2 })
  })

  it('deletes class via DELETE /classes/:id', async () => {
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' })
    await deleteClass(4)
    expect(deleteSpy).toHaveBeenCalledWith('/classes/4')
  })

  it('propagates 400 errors unchanged (no extra wrapping)', async () => {
    const err = { response: { status: 400, data: { detail: '该班级下还有学生，无法删除' } } }
    vi.spyOn(apiClient, 'delete').mockRejectedValue(err)
    await expect(deleteClass(4)).rejects.toBe(err)
  })
})
