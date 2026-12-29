import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import type { ClassSubject } from './types'
import {
  filterScoreRelatedClassSubjects,
  filterTeachingClassSubjects,
  invalidateClassSubjectsCache,
  toSubjectOptions,
  useClassSubjects,
  writeClassSubjectsCache,
} from './useClassSubjects'

const ROWS: ClassSubject[] = [
  {
    id: 101,
    class_id: 1,
    subject_id: 10,
    subject_name: '语文',
    teacher_id: 5,
    is_teaching: true,
    is_score_related: true,
  },
  {
    id: 102,
    class_id: 1,
    subject_id: 20,
    subject_name: '音乐',
    teacher_id: null,
    is_teaching: false,
    is_score_related: true,
  },
  {
    id: 103,
    class_id: 1,
    subject_id: 30,
    subject_name: '体育',
    teacher_id: 6,
    is_teaching: true,
    is_score_related: false,
  },
]

const ALL_SUBJECTS = [
  { id: 10, name: '语文' },
  { id: 20, name: '音乐' },
  { id: 30, name: '体育' },
  { id: 40, name: '美术' },
]

describe('useClassSubjects', () => {
  beforeEach(() => {
    act(() => {
      invalidateClassSubjectsCache()
    })
  })

  afterEach(() => {
    act(() => {
      invalidateClassSubjectsCache()
    })
    vi.restoreAllMocks()
  })

  it('pure filters separate is_score_related from is_teaching and map subject options', () => {
    expect(filterScoreRelatedClassSubjects(ROWS).map((r) => r.subject_id)).toEqual([10, 20])
    expect(filterTeachingClassSubjects(ROWS).map((r) => r.subject_id)).toEqual([10, 30])
    expect(toSubjectOptions(filterScoreRelatedClassSubjects(ROWS))).toEqual([
      { id: 10, name: '语文' },
      { id: 20, name: '音乐' },
    ])
  })

  it('returns [] without HTTP request for falsy classId', async () => {
    const get = vi.spyOn(apiClient, 'get')
    const { result } = renderHook(() => useClassSubjects(ALL_SUBJECTS))

    await expect(result.current.ensureClassSubjects(null)).resolves.toEqual([])
    await expect(result.current.ensureClassSubjects(undefined)).resolves.toEqual([])
    await expect(result.current.ensureClassSubjects(0)).resolves.toEqual([])
    expect(get).not.toHaveBeenCalled()
  })

  it('loads class subjects once into module-level shared cache and exposes scoreSubjectsFor semantics', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue(ROWS as never)
    const first = renderHook(() => useClassSubjects(ALL_SUBJECTS))

    let loaded: ClassSubject[] = []
    await act(async () => {
      loaded = await first.result.current.ensureClassSubjects(1)
    })
    expect(loaded).toEqual(ROWS)
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith('/subjects/class/1')
    expect(first.result.current.scoreSubjectsFor(1)).toEqual([
      { id: 10, name: '语文' },
      { id: 20, name: '音乐' },
    ])
    expect(first.result.current.scoreSubjectsFor(null)).toEqual(ALL_SUBJECTS)
    expect(first.result.current.scoreSubjectsFor(2)).toEqual([])
    expect(first.result.current.teachingSubjectsFor(1)).toEqual([
      { id: 10, name: '语文' },
      { id: 30, name: '体育' },
    ])
    expect(first.result.current.classSubjectsFor(1)).toEqual(ROWS)

    await act(async () => {
      await first.result.current.ensureClassSubjects(1)
    })
    expect(get).toHaveBeenCalledTimes(1)

    const second = renderHook(() => useClassSubjects(() => []))
    // Plain array and { current } ref-like sources both supported
    const refSource = renderHook(() => useClassSubjects({ current: ALL_SUBJECTS }))
    await act(async () => {
      await refSource.result.current.ensureClassSubjects(1)
    })
    expect(get).toHaveBeenCalledTimes(1)
    expect(refSource.result.current.scoreSubjectsFor(null)).toEqual(ALL_SUBJECTS)
    expect(second.result.current.classSubjectsCache['1']).toEqual(ROWS)
  })

  it('caches [] on failed load and never rejects (matching legacy composable)', async () => {
    const get = vi.spyOn(apiClient, 'get').mockRejectedValue({ response: { data: { detail: '403' } } })
    const { result } = renderHook(() => useClassSubjects(ALL_SUBJECTS))

    await act(async () => {
      await expect(result.current.ensureClassSubjects(8)).resolves.toEqual([])
    })
    expect(result.current.classSubjectsCache['8']).toEqual([])
    expect(result.current.scoreSubjectsFor(8)).toEqual([])

    await act(async () => {
      await result.current.ensureClassSubjects(8)
    })
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('tracks reactive loading state and stays safe when unmounted before fetch resolves', async () => {
    const resolvers: Array<(value: ClassSubject[]) => void> = []
    vi.spyOn(apiClient, 'get').mockImplementation(
      () =>
        new Promise<ClassSubject[]>((resolve) => {
          resolvers.push(resolve)
        }) as never,
    )

    const hook = renderHook(() => useClassSubjects(ALL_SUBJECTS))
    let request!: Promise<ClassSubject[]>
    act(() => {
      request = hook.result.current.ensureClassSubjects(77)
    })
    expect(hook.result.current.loading).toBe(true)
    expect(resolvers).toHaveLength(1)

    await act(async () => {
      resolvers[0]([ROWS[0]])
      await request
    })
    expect(hook.result.current.loading).toBe(false)
    expect(hook.result.current.classSubjectsFor(77)).toEqual([ROWS[0]])

    let second!: Promise<ClassSubject[]>
    act(() => {
      second = hook.result.current.ensureClassSubjects(78)
    })
    expect(resolvers).toHaveLength(2)
    hook.unmount()
    await act(async () => {
      resolvers[1]([ROWS[1]])
      await expect(second).resolves.toEqual([ROWS[1]])
    })
  })

  it('invalidates a single class or entire cache on demand', async () => {
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce([ROWS[0]] as never)
      .mockResolvedValueOnce([ROWS[2]] as never)
      .mockResolvedValueOnce([ROWS[1]] as never)
    const { result } = renderHook(() => useClassSubjects(ALL_SUBJECTS))

    await act(async () => {
      await result.current.ensureClassSubjects(1)
    })
    act(() => {
      result.current.invalidateClassSubjects(1)
    })
    expect(result.current.classSubjectsFor(1)).toEqual([])

    await act(async () => {
      await result.current.ensureClassSubjects(1)
    })
    expect(get).toHaveBeenCalledTimes(2)
    expect(result.current.scoreSubjectsFor(1)).toEqual([])

    act(() => {
      invalidateClassSubjectsCache()
    })
    expect(result.current.classSubjectsCache).toEqual({})
  })

  it('reads latest module cache even from scoreSubjectsFor/teachingSubjectsFor/classSubjectsFor closures captured on first render', async () => {
    vi.spyOn(apiClient, 'get').mockResolvedValue(ROWS as never)
    const firstClosures: Array<{
      score: ReturnType<typeof useClassSubjects>['scoreSubjectsFor']
      teaching: ReturnType<typeof useClassSubjects>['teachingSubjectsFor']
      rows: ReturnType<typeof useClassSubjects>['classSubjectsFor']
    }> = []
    const hook = renderHook(() => {
      const r = useClassSubjects(ALL_SUBJECTS)
      if (firstClosures.length === 0) {
        firstClosures.push({
          score: r.scoreSubjectsFor,
          teaching: r.teachingSubjectsFor,
          rows: r.classSubjectsFor,
        })
      }
      return r
    })

    const captured = firstClosures[0]
    await act(async () => {
      await hook.result.current.ensureClassSubjects(1)
    })

    // Immediately invoke the OLD references captured on first render.
    expect(captured.score(1)).toEqual([
      { id: 10, name: '语文' },
      { id: 20, name: '音乐' },
    ])
    expect(captured.teaching(1)).toEqual([
      { id: 10, name: '语文' },
      { id: 30, name: '体育' },
    ])
    expect(captured.rows(1)).toEqual(ROWS)
  })

  it('protects cache against stale in-flight responses after invalidation (resolve B then late A)', async () => {
    const resolvers: Array<(rows: ClassSubject[]) => void> = []
    const get = vi.spyOn(apiClient, 'get').mockImplementation(
      () =>
        new Promise<ClassSubject[]>((resolve) => {
          resolvers.push(resolve)
        }) as never,
    )
    const rowA: ClassSubject = { ...ROWS[0], subject_id: 11, subject_name: '旧请求科目A' }
    const rowB: ClassSubject = { ...ROWS[0], subject_id: 22, subject_name: '新请求科目B' }

    const hook = renderHook(() => useClassSubjects(ALL_SUBJECTS))
    let pA!: Promise<ClassSubject[]>
    act(() => {
      pA = hook.result.current.ensureClassSubjects(5)
    })
    expect(resolvers).toHaveLength(1)

    act(() => {
      invalidateClassSubjectsCache(5)
    })
    let pB!: Promise<ClassSubject[]>
    act(() => {
      pB = hook.result.current.ensureClassSubjects(5)
    })
    expect(get).toHaveBeenCalledTimes(2)
    expect(resolvers).toHaveLength(2)

    await act(async () => {
      resolvers[1]([rowB])
      await pB
    })
    expect(hook.result.current.classSubjectsFor(5)).toEqual([rowB])

    await act(async () => {
      resolvers[0]([rowA])
      await pA
    })
    // Late A must neither overwrite B in cache nor delete B's in-flight bookkeeping.
    expect(hook.result.current.classSubjectsFor(5)).toEqual([rowB])

    let again: ClassSubject[] = []
    await act(async () => {
      again = await hook.result.current.ensureClassSubjects(5)
    })
    expect(again).toEqual([rowB])
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('does not let a stale failed request overwrite newer cache entries with []', async () => {
    const rejecters: Array<(err: unknown) => void> = []
    const resolvers: Array<(rows: ClassSubject[]) => void> = []
    vi.spyOn(apiClient, 'get').mockImplementation(
      () =>
        new Promise<ClassSubject[]>((resolve, reject) => {
          resolvers.push(resolve)
          rejecters.push(reject)
        }) as never,
    )
    const hook = renderHook(() => useClassSubjects(ALL_SUBJECTS))

    let pOld!: Promise<ClassSubject[]>
    act(() => {
      pOld = hook.result.current.ensureClassSubjects(6)
    })
    act(() => {
      invalidateClassSubjectsCache(6)
    })
    let pNew!: Promise<ClassSubject[]>
    act(() => {
      pNew = hook.result.current.ensureClassSubjects(6)
    })

    await act(async () => {
      resolvers[1]([ROWS[0]])
      await pNew
    })
    await act(async () => {
      rejecters[0](new Error('late network failure'))
      await expect(pOld).resolves.toBeDefined()
    })
    expect(hook.result.current.classSubjectsFor(6)).toEqual([ROWS[0]])
  })

  it('does not overwrite manual writeClassSubjectsCache entries with a late in-flight response', async () => {
    let resolveInFlight!: (rows: ClassSubject[]) => void
    const get = vi.spyOn(apiClient, 'get').mockImplementation(
      () =>
        new Promise<ClassSubject[]>((resolve) => {
          resolveInFlight = resolve
        }) as never,
    )
    const manualRows: ClassSubject[] = [{ ...ROWS[2], subject_id: 99, subject_name: '手动写入科目' }]
    const hook = renderHook(() => useClassSubjects(ALL_SUBJECTS))

    let p!: Promise<ClassSubject[]>
    act(() => {
      p = hook.result.current.ensureClassSubjects(9)
    })
    expect(get).toHaveBeenCalledTimes(1)

    act(() => {
      writeClassSubjectsCache(9, manualRows)
    })
    await act(async () => {
      resolveInFlight([ROWS[0]])
      await p
    })

    expect(hook.result.current.classSubjectsFor(9)).toEqual(manualRows)
    let ensured: ClassSubject[] = []
    await act(async () => {
      ensured = await hook.result.current.ensureClassSubjects(9)
    })
    expect(ensured).toEqual(manualRows)
    expect(get).toHaveBeenCalledTimes(1)
  })
})
