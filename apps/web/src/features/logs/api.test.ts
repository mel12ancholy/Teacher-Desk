import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import { buildLogQueryParams, getLogStats, listLogs } from './api'

describe('logs/api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('listLogs passes exact params to GET /logs and returns unwrapped payload', async () => {
    const payload = { total: 1, data: [] }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(payload as never)
    const params = { page: 2, page_size: 10, action: '登录', start_date: '2026-01-01', end_date: '2026-01-31' }
    await expect(listLogs(params)).resolves.toEqual(payload)
    expect(spy).toHaveBeenCalledWith('/logs', { params })
  })

  it('getLogStats calls GET /logs/stats/summary', async () => {
    const stats = { total: 10, today: 2, action_stats: [], target_stats: [] }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(stats as never)
    await expect(getLogStats()).resolves.toEqual(stats)
    expect(spy).toHaveBeenCalledWith('/logs/stats/summary')
  })

  it('buildLogQueryParams omits empty filter keys and keeps page/page_size', () => {
    expect(buildLogQueryParams({ action: '', target_type: '', start_date: '', end_date: '' }, 1, 20)).toEqual({
      page: 1,
      page_size: 20,
    })
    expect(
      buildLogQueryParams({ action: '导出', target_type: '成绩', start_date: '2026-02-01', end_date: '' }, 3, 50),
    ).toEqual({
      page: 3,
      page_size: 50,
      action: '导出',
      target_type: '成绩',
      start_date: '2026-02-01',
    })
  })

  it('propagates 400 rejection untouched', async () => {
    const err = { response: { status: 400, data: { detail: 'bad date' } } }
    vi.spyOn(apiClient, 'get').mockRejectedValue(err)
    await expect(listLogs({ page: 1, page_size: 20 })).rejects.toBe(err)
  })
})
