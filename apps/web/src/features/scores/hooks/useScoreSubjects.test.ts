import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { apiClient } from '@web/app/apiClient'
import { useScoreSubjects } from './useScoreSubjects'
import type { SubjectOption } from '../types'

const fullSubjects: SubjectOption[] = [
  { id: 11, name: '语文', full_score: 100 },
  { id: 12, name: '数学', full_score: 120 },
]

const classSubjects = [
  { id: 1, class_id: 1, subject_id: 11, subject_name: '语文', is_teaching: true, is_score_related: true },
  { id: 2, class_id: 1, subject_id: 12, subject_name: '数学', is_teaching: true, is_score_related: true },
  { id: 3, class_id: 1, subject_id: 13, subject_name: '体育', is_teaching: true, is_score_related: false },
]

describe('useScoreSubjects', () => {
  let getSpy: MockInstance<typeof apiClient.get>

  beforeEach(() => {
    getSpy = vi.spyOn(apiClient, 'get')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('rejects on HTTP failure without caching failure, then allows successful retry', async () => {
    const failure = { response: { status: 403, data: { detail: '无权访问该班级科目' } } }
    getSpy.mockRejectedValueOnce(failure).mockResolvedValueOnce(classSubjects)

    const { result } = renderHook(() => useScoreSubjects(fullSubjects))
    let firstError: unknown = null
    await act(async () => {
      await result.current.ensureClassScoreSubjects(1).catch((err) => {
        firstError = err
      })
    })

    expect(firstError).toBe(failure)
    expect(result.current.cache).toEqual({})
    expect(result.current.scoreSubjectsFor(1)).toEqual([])
    expect(getSpy).toHaveBeenCalledTimes(1)

    let retried: Awaited<ReturnType<typeof result.current.ensureClassScoreSubjects>> = []
    await act(async () => {
      retried = await result.current.ensureClassScoreSubjects(1)
    })
    expect(retried.map((s) => s.id)).toEqual([11, 12])
    expect(getSpy).toHaveBeenCalledTimes(2)
    expect(result.current.cache['1']?.map((s) => s.id)).toEqual([11, 12])
  })

  it('refreshes cached options full_score when subjects dictionary arrives after class cache', async () => {
    getSpy.mockResolvedValue(classSubjects)
    const { result, rerender } = renderHook(
      ({ allSubjects }: { allSubjects: SubjectOption[] }) => useScoreSubjects(allSubjects),
      { initialProps: { allSubjects: [] as SubjectOption[] } },
    )

    await act(async () => {
      await result.current.ensureClassScoreSubjects(1)
    })
    expect(result.current.cache['1']?.find((s) => s.id === 12)?.full_score).toBeNull()

    rerender({ allSubjects: fullSubjects })
    await waitFor(() => {
      expect(result.current.cache['1']?.find((s) => s.id === 12)?.full_score).toBe(120)
    })
    expect(result.current.scoreSubjectsFor(1).find((s) => s.id === 11)?.full_score).toBe(100)
    // Still served from cache (no extra HTTP request for enrichment).
    expect(getSpy).toHaveBeenCalledTimes(1)
  })
})
