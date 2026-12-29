import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  addStudentPoints,
  completePointExchange,
  createPointItem,
  createPointRule,
  exchangePointItem,
  getPointExchanges,
  getPointItems,
  getPointRanking,
  getPointRules,
  getPointStats,
  getStudentPointAccount,
  getStudentPointRecords,
  listStudents,
  updatePointItem,
  updatePointRule,
} from './api'

describe('points api serialization via shared apiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses unwrapped apiClient URLs without /api prefix and never touches legacy /points/my', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'apps/web/src/features/points/api.ts'), 'utf-8')
    expect(src.includes('axios')).toBe(false)
    expect(src.includes('/points/my')).toBe(false)
    expect(/fetch\s*\(/.test(src)).toBe(false)
  })

  it('requests stats and ranking with exact params omitting null class_id', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({} as never)
    await getPointStats()
    expect(getSpy).toHaveBeenLastCalledWith('/points/stats')

    await getPointRanking({ class_id: null, limit: 50 })
    expect(getSpy).toHaveBeenLastCalledWith('/points/ranking', { params: { limit: 50 } })

    await getPointRanking({ class_id: 3, limit: 20 })
    expect(getSpy).toHaveBeenLastCalledWith('/points/ranking', { params: { limit: 20, class_id: 3 } })
  })

  it('serializes rules and items list filters and admin CRUD bodies', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({} as never)
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({} as never)

    await getPointRules(null)
    expect(getSpy).toHaveBeenLastCalledWith('/points/rules', { params: {} })
    await getPointRules('behavior')
    expect(getSpy).toHaveBeenLastCalledWith('/points/rules', { params: { category: 'behavior' } })

    const ruleBody = {
      name: '按时交作业',
      description: '按时完成',
      category: 'homework',
      points: 5,
      condition_type: 'manual',
      condition_value: null,
    }
    await createPointRule(ruleBody)
    expect(postSpy).toHaveBeenLastCalledWith('/points/rules', ruleBody)
    await updatePointRule(8, { is_active: false })
    expect(putSpy).toHaveBeenLastCalledWith('/points/rules/8', { is_active: false })

    await getPointItems(null)
    expect(getSpy).toHaveBeenLastCalledWith('/points/items', { params: {} })
    await getPointItems('virtual')
    expect(getSpy).toHaveBeenLastCalledWith('/points/items', { params: { item_type: 'virtual' } })

    const itemBody = {
      name: '免作业券',
      description: '免一次作业',
      item_type: 'virtual',
      points_cost: 50,
      stock: -1,
      image_url: null,
    }
    await createPointItem(itemBody)
    expect(postSpy).toHaveBeenLastCalledWith('/points/items', itemBody)
    await updatePointItem(2, { stock: 3, is_active: true })
    expect(putSpy).toHaveBeenLastCalledWith('/points/items/2', { stock: 3, is_active: true })
  })

  it('posts add points and exchange bodies to exact endpoints', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({} as never)
    const addBody = {
      student_id: 11,
      points: -10,
      description: '迟到',
      source_type: 'manual',
    }
    await addStudentPoints(11, addBody)
    expect(postSpy).toHaveBeenLastCalledWith('/points/students/11/add', addBody)

    const exchangeBody = { item_id: 2, quantity: 1, student_id: 11 }
    await exchangePointItem(exchangeBody)
    expect(postSpy).toHaveBeenLastCalledWith('/points/exchange', exchangeBody)
  })

  it('serializes exchange list filters, completion without body, and per-student records', async () => {
    const getSpy: MockInstance<typeof apiClient.get> = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValue({ total: 0, data: [] } as never)
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({} as never)

    await getPointExchanges({ status: null, page: 1, page_size: 20 })
    expect(getSpy).toHaveBeenLastCalledWith('/points/exchanges', {
      params: { page: 1, page_size: 20 },
    })
    await getPointExchanges({ status: 'pending', page: 2, page_size: 10 })
    expect(getSpy).toHaveBeenLastCalledWith('/points/exchanges', {
      params: { page: 2, page_size: 10, status: 'pending' },
    })

    await completePointExchange(42)
    expect(putSpy).toHaveBeenLastCalledWith('/points/exchanges/42/complete')

    await getStudentPointAccount(11)
    expect(getSpy).toHaveBeenLastCalledWith('/points/students/11')

    await getStudentPointRecords(11, { page: 3, page_size: 20 })
    expect(getSpy).toHaveBeenLastCalledWith('/points/records/11', {
      params: { page: 3, page_size: 20 },
    })
  })

  it('serializes students list with page_size and optional class_id', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ total: 0, data: [] } as never)
    await listStudents({ page_size: 1000 })
    expect(getSpy).toHaveBeenLastCalledWith('/students', { params: { page_size: 1000 } })
    await listStudents({ page_size: 1000, class_id: 4 })
    expect(getSpy).toHaveBeenLastCalledWith('/students', {
      params: { page_size: 1000, class_id: 4 },
    })
  })
})
