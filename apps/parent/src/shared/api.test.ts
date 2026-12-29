import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@parent/app/apiClient'
import {
  getHomework,
  getNotifications,
  getScores,
  getStats,
  getStudent,
  verifyCode,
} from './api'
import type {
  ParentHomeworkResponse,
  ParentNotificationsResponse,
  ParentScoresResponse,
  ParentStatsResponse,
  ParentStudentInfo,
  VerifyCodeResponse,
} from './types'

describe('parent shared api.ts serialization via apiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('verifyCode GETs /parent/verify/{code} and unwraps response directly', async () => {
    const payload: VerifyCodeResponse = { valid: true, message: 'ok', student_name: '小明', class_name: '三班' }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)

    const result = await verifyCode('ABCD1234')
    expect(result).toEqual(payload)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('/parent/verify/ABCD1234')
  })

  it('URL-encodes path code parameter safely', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue({} as ParentStudentInfo)
    await getStudent('AB CD')
    expect(spy).toHaveBeenCalledWith('/parent/student/AB%20CD')
  })

  it('getStudent GETs /parent/student/{code}', async () => {
    const payload: ParentStudentInfo = {
      student_id: 42,
      student_name: '小明',
      student_no: 'S001',
      class_id: 7,
      class_name: '三班',
      gender: 'male',
      parent_code: 'ABCD1234',
    }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    const result = await getStudent('ABCD1234')
    expect(result).toEqual(payload)
    expect(spy).toHaveBeenCalledWith('/parent/student/ABCD1234')
  })

  it('getScores passes exact semester/page/page_size params', async () => {
    const payload: ParentScoresResponse = { total: 1, student_name: '小明', scores: [] }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    const params = { semester: '2025-2', page: 2, page_size: 10 }
    const result = await getScores('ABCD1234', params)
    expect(result).toEqual(payload)
    expect(spy).toHaveBeenCalledWith('/parent/scores/ABCD1234', { params })
  })

  it('getHomework passes page and page_size params', async () => {
    const payload: ParentHomeworkResponse = { total: 0, homeworks: [] }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    await getHomework('ABCD1234', { page: 3, page_size: 10 })
    expect(spy).toHaveBeenCalledWith('/parent/homework/ABCD1234', {
      params: { page: 3, page_size: 10 },
    })
  })

  it('getNotifications passes page and page_size params', async () => {
    const payload: ParentNotificationsResponse = { total: 0, notifications: [] }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    await getNotifications('ABCD1234', { page: 1, page_size: 10 })
    expect(spy).toHaveBeenCalledWith('/parent/notifications/ABCD1234', {
      params: { page: 1, page_size: 10 },
    })
  })

  it('getStats calls /parent/stats/{code} with optional semester params', async () => {
    const payload: ParentStatsResponse = {
      student_name: '小明',
      class_name: '三班',
      semester: '全部',
      total_exams: 0,
      average_score: 0,
      total_attendance_days: 0,
      attendance_rate: 100,
    }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload)
    await getStats('ABCD1234')
    expect(spy).toHaveBeenNthCalledWith(1, '/parent/stats/ABCD1234', { params: undefined })
    await getStats('ABCD1234', { semester: '2025-1' })
    expect(spy).toHaveBeenNthCalledWith(2, '/parent/stats/ABCD1234', {
      params: { semester: '2025-1' },
    })
  })

  it('propagates ParentApiError rejections without swallowing', async () => {
    const error = Object.assign(new Error('家长码已过期'), { detail: '家长码已过期', status: 403 })
    vi.spyOn(apiClient, 'get').mockRejectedValue(error)
    await expect(getScores('EXPIRED1', { page: 1, page_size: 10 })).rejects.toBe(error)
  })
})
