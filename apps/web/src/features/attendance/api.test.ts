import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  createAttendance,
  createAttendancesBatch,
  createClassAttendanceBatch,
  deleteAttendance,
  getClassAttendanceStats,
  getStudentAttendanceStats,
  listAttendances,
  listClasses,
  listStudents,
  updateAttendance,
} from './api'
import { extractErrorDetail, resolveInlineError } from './errorDetail'

describe('attendance api serialization (baseURL /api, no /api prefix, unwrapped return)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists classes via GET /classes and returns unwrapped payload', async () => {
    const payload = [{ id: 1, name: '七(1)班' }]
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    const result = await listClasses()
    expect(spy).toHaveBeenCalledWith('/classes')
    expect(result).toBe(payload)
  })

  it('lists students with page and page_size params', async () => {
    const payload = { total: 2, data: [{ id: 1, name: '张三' }] }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    await expect(listStudents({ page: 1, page_size: 1000 })).resolves.toEqual(payload)
    expect(spy).toHaveBeenCalledWith('/students', { params: { page: 1, page_size: 1000 } })

    await listStudents()
    expect(spy).toHaveBeenLastCalledWith('/students', { params: { page: 1, page_size: 1000 } })
  })

  it('lists attendances with exact backend filter and pagination params', async () => {
    const params = {
      class_id: 3,
      student_id: 8,
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      status: 'late',
      page: 2,
      page_size: 20,
    }
    const payload = { total: 21, data: [{ id: 11 }] }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    await expect(listAttendances(params)).resolves.toEqual(payload)
    expect(spy).toHaveBeenCalledWith('/attendance', { params })
  })

  it('creates attendance via POST /attendance with exact body', async () => {
    const body = { student_id: 5, class_id: 3, date: '2026-12-10', status: 'present' as const, remark: '准点' }
    const spy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 99, ...body })
    await createAttendance(body)
    expect(spy).toHaveBeenCalledWith('/attendance', body)
  })

  it('updates attendance via PUT /attendance/:id with status and remark', async () => {
    const body = { status: 'leave' as const, remark: '病假半天' }
    const spy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 7 })
    await updateAttendance(7, body)
    expect(spy).toHaveBeenCalledWith('/attendance/7', body)
  })

  it('deletes attendance via DELETE /attendance/:id', async () => {
    const spy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: '考勤记录删除成功' })
    await expect(deleteAttendance(12)).resolves.toEqual({ message: '考勤记录删除成功' })
    expect(spy).toHaveBeenCalledWith('/attendance/12')
  })

  it('requests class attendance statistics with start_date and end_date query params', async () => {
    const stats = { total: 10, present: 8, absent: 1, late: 1, leave: 0, attendance_rate: 80 }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(stats)
    const params = { start_date: '2026-12-01', end_date: '2026-12-31' }
    await expect(getClassAttendanceStats(4, params)).resolves.toEqual(stats)
    expect(spy).toHaveBeenCalledWith('/attendance/statistics/class/4', { params })
  })

  it('requests student attendance statistics with start_date and end_date query params', async () => {
    const stats = { total: 5, present: 5, absent: 0, late: 0, leave: 0, attendance_rate: 100 }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(stats)
    const params = { start_date: '2026-11-01', end_date: '2026-11-30' }
    await expect(getStudentAttendanceStats(19, params)).resolves.toEqual(stats)
    expect(spy).toHaveBeenCalledWith('/attendance/statistics/student/19', { params })
  })

  it('posts per-student batch body { attendances } to /attendance/batch', async () => {
    const body = {
      attendances: [
        { student_no: '001', class_id: 2, date: '2026-12-10', status: 'present' as const, remark: '' },
        { student_no: '002', class_id: 2, date: '2026-12-10', status: 'absent' as const, remark: '旷课' },
      ],
    }
    const resultBody = { success: 2, failed: 0, errors: [] }
    const spy = vi.spyOn(apiClient, 'post').mockResolvedValue(resultBody)
    await expect(createAttendancesBatch(body)).resolves.toEqual(resultBody)
    expect(spy).toHaveBeenCalledWith('/attendance/batch', body)
  })

  it('posts class uniform body to /attendance/class-batch', async () => {
    const body = { class_id: 2, date: '2026-12-10', status: 'present' as const, remark: '' }
    const spy = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: 30, failed: 0, errors: [] })
    await createClassAttendanceBatch(body)
    expect(spy).toHaveBeenCalledWith('/attendance/class-batch', body)
  })

  it('propagates HTTP error objects unchanged without extra toast', async () => {
    const err = { response: { status: 400, data: { detail: '该日期已有考勤记录' } } }
    vi.spyOn(apiClient, 'post').mockRejectedValue(err)
    await expect(createAttendance({ student_id: 1, class_id: 1, date: '2026-12-01', status: 'present' })).rejects.toBe(err)
  })
})

describe('errorDetail helpers', () => {
  it('extracts backend string detail and ignores network error strings', () => {
    expect(extractErrorDetail({ response: { data: { detail: '学生不存在或不在该班级' } } })).toBe('学生不存在或不在该班级')
    expect(extractErrorDetail({ response: { data: { detail: '   ' } } })).toBeNull()
    expect(extractErrorDetail({ response: { data: { detail: ['not-string'] } } })).toBeNull()
    expect(extractErrorDetail(new Error('Network Error'))).toBeNull()
    expect(extractErrorDetail({ response: { data: { detail: 'Network Error' } } })).toBeNull()
    expect(extractErrorDetail(null)).toBeNull()
  })

  it('resolveInlineError falls back to localized string rather than Network Error', () => {
    expect(resolveInlineError(new Error('Network Error'), '加载考勤记录失败')).toBe('加载考勤记录失败')
    expect(resolveInlineError({ response: { data: { detail: '无权访问该班级' } } }, '加载考勤记录失败')).toBe('无权访问该班级')
  })
})
