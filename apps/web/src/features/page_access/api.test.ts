import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import { batchUpdatePageAccess, getPageAccessConfigs } from './api'

describe('page_access/api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('getPageAccessConfigs calls GET /page-access', async () => {
    const rows = [{ id: 1, role: 'teacher', page_path: '/scores', is_visible: false, updated_at: '2026-01-01T00:00:00' }]
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(rows as never)
    await expect(getPageAccessConfigs()).resolves.toEqual(rows)
    expect(spy).toHaveBeenCalledWith('/page-access')
  })

  it('batchUpdatePageAccess sends PUT /page-access with { configs } body', async () => {
    const payload = {
      configs: [
        { role: 'teacher', page_path: '/scores', is_visible: false },
        { role: 'admin', page_path: '/dashboard', is_visible: true },
      ],
    }
    const spy = vi.spyOn(apiClient, 'put').mockResolvedValue([] as never)
    await batchUpdatePageAccess(payload)
    expect(spy).toHaveBeenCalledWith('/page-access', payload)
  })

  it('propagates 400 invalid role rejection untouched', async () => {
    const err = { response: { status: 400, data: { detail: '无效角色: bad' } } }
    vi.spyOn(apiClient, 'put').mockRejectedValue(err)
    await expect(batchUpdatePageAccess({ configs: [{ role: 'bad', page_path: '/x', is_visible: true }] })).rejects.toBe(err)
  })
})
