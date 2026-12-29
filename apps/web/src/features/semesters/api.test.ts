import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import { createSemester, deleteSemester, extractErrorDetail, initSemesters, listSemesters, updateSemester } from './api'

describe('semesters api serialization', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists semesters via GET /semesters', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    await listSemesters()
    expect(get).toHaveBeenCalledWith('/semesters')
  })

  it('creates and updates semesters with exact body', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 1 } as never)
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 1 } as never)

    await createSemester({ name: '2026-1', year: 2026 })
    expect(post).toHaveBeenCalledWith('/semesters', { name: '2026-1', year: 2026 })

    await updateSemester(9, { name: '2026-2', year: 2026 })
    expect(put).toHaveBeenCalledWith('/semesters/9', { name: '2026-2', year: 2026 })
  })

  it('deletes by id and posts /semesters/init without request body', async () => {
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' } as never)
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ message: 'ok', count: 4, semesters: [] } as never)

    await deleteSemester(4)
    expect(del).toHaveBeenCalledWith('/semesters/4')

    await initSemesters()
    expect(post).toHaveBeenCalledWith('/semesters/init')
  })

  it('extracts backend string detail and falls back otherwise', () => {
    expect(
      extractErrorDetail({ response: { data: { detail: '该学期已有 2 条超行分明细记录' } } }, 'fallback'),
    ).toBe('该学期已有 2 条超行分明细记录')
    expect(extractErrorDetail({ response: { data: {} } }, 'fallback')).toBe('fallback')
    expect(extractErrorDetail('cancel', 'fallback')).toBe('fallback')
  })
})
