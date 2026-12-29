import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  batchCreateStudents,
  batchGenerateParentCodes,
  createStudent,
  deleteStudent,
  generateParentCode,
  getStudent,
  listClasses,
  listStudents,
  revokeParentCode,
  updateStudent,
} from './api'

describe('students api serialization', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists classes via GET /classes', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([])
    await listClasses()
    expect(getSpy).toHaveBeenCalledWith('/classes')
  })

  it('serializes student list filters and pagination exactly into params', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ total: 0, data: [] })
    await listStudents({ class_id: 3, name: '张', page: 2, page_size: 50 })
    expect(getSpy).toHaveBeenCalledWith('/students', {
      params: { class_id: 3, name: '张', page: 2, page_size: 50 },
    })
  })

  it('passes null class_id and empty name like legacy loadStudents', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ total: 0, data: [] })
    await listStudents({ class_id: null, name: '', page: 1, page_size: 20 })
    expect(getSpy).toHaveBeenCalledWith('/students', {
      params: { class_id: null, name: '', page: 1, page_size: 20 },
    })
  })

  it('passes export params { class_id: undefined, page: 1, page_size: 1000 } verbatim', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ total: 0, data: [] })
    await listStudents({ class_id: undefined, page: 1, page_size: 1000 })
    expect(getSpy).toHaveBeenCalledWith('/students', {
      params: { class_id: undefined, page: 1, page_size: 1000 },
    })
  })

  it('creates student with exact StudentCreate payload', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 11 })
    const payload = {
      name: '张三',
      student_no: '001',
      gender: 'male' as const,
      class_id: 2,
      phone: '13800138000',
      parent_phone: '13900139000',
      address: '北京市',
    }
    await createStudent(payload)
    expect(postSpy).toHaveBeenCalledWith('/students', payload)
  })

  it('updates student via PUT /students/:id with partial or full body', async () => {
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 11 })
    await updateStudent(11, { phone: '13600000000' })
    expect(putSpy).toHaveBeenCalledWith('/students/11', { phone: '13600000000' })

    await updateStudent(12, {
      name: '李四',
      student_no: '002',
      gender: 'female',
      class_id: 1,
      phone: '',
      parent_phone: '',
      address: '',
    })
    expect(putSpy).toHaveBeenLastCalledWith('/students/12', {
      name: '李四',
      student_no: '002',
      gender: 'female',
      class_id: 1,
      phone: '',
      parent_phone: '',
      address: '',
    })
  })

  it('gets and deletes students by id', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ id: 8 })
    await getStudent(8)
    expect(getSpy).toHaveBeenCalledWith('/students/8')

    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' })
    await deleteStudent(8)
    expect(deleteSpy).toHaveBeenCalledWith('/students/8')
  })

  it('posts batch import payload { students } to /students/batch', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: 1, failed: 0 })
    const body = {
      students: [
        {
          row: 2,
          name: '张三',
          student_no: '001',
          gender: 'male' as const,
          phone: '13800138000',
          parent_phone: '',
          address: '',
          class_id: 4,
        },
      ],
    }
    await batchCreateStudents(body)
    expect(postSpy).toHaveBeenCalledWith('/students/batch', body)
  })

  it('posts generate-code with empty object body to parent endpoint', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      student_id: 9,
      student_name: '张三',
      parent_code: 'ABCD1234',
    })
    const res = await generateParentCode(9)
    expect(postSpy).toHaveBeenCalledWith('/parent/students/9/generate-code', {})
    expect(res.parent_code).toBe('ABCD1234')
  })

  it('posts raw array of student ids to batch-generate-codes endpoint', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ generated_count: 2, students: [] })
    await batchGenerateParentCodes([9, 10])
    expect(postSpy).toHaveBeenCalledWith('/parent/students/batch-generate-codes', [9, 10])
  })

  it('deletes /parent/students/:id/revoke-code for revoke', async () => {
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' })
    await revokeParentCode(9)
    expect(deleteSpy).toHaveBeenCalledWith('/parent/students/9/revoke-code')
  })
})
