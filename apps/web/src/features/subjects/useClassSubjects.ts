import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { getClassSubjects } from './api'
import type { ClassSubject, SubjectOption } from './types'

export type SubjectsSource =
  | readonly SubjectOption[]
  | { current?: readonly SubjectOption[] | null }
  | (() => readonly SubjectOption[])

export interface UseClassSubjectsResult {
  classSubjectsCache: Record<string, ClassSubject[]>
  loading: boolean
  ensureClassSubjects: (
    classId: number | string | null | undefined,
  ) => Promise<ClassSubject[]>
  scoreSubjectsFor: (classId: number | string | null | undefined) => SubjectOption[]
  teachingSubjectsFor: (classId: number | string | null | undefined) => SubjectOption[]
  classSubjectsFor: (classId: number | string | null | undefined) => ClassSubject[]
  invalidateClassSubjects: (classId?: number | string) => void
}

interface StoreState {
  cache: Record<string, ClassSubject[]>
  loadingCount: number
}

let storeState: StoreState = { cache: {}, loadingCount: 0 }
const listeners = new Set<() => void>()
const inFlight = new Map<string, Promise<ClassSubject[]>>()
let globalGeneration = 0
const keyGenerations = new Map<string, number>()

function currentKeyGeneration(key: string): number {
  return keyGenerations.get(key) ?? 0
}

function notify(): void {
  for (const listener of [...listeners]) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): StoreState {
  return storeState
}

function writeEntry(key: string, rows: ClassSubject[]): void {
  storeState = { ...storeState, cache: { ...storeState.cache, [key]: rows } }
  notify()
}

export function filterScoreRelatedClassSubjects(
  rows: readonly ClassSubject[],
): ClassSubject[] {
  return rows.filter((row) => row.is_score_related)
}

export function filterTeachingClassSubjects(
  rows: readonly ClassSubject[],
): ClassSubject[] {
  return rows.filter((row) => row.is_teaching)
}

export function toSubjectOptions(rows: readonly ClassSubject[]): SubjectOption[] {
  return rows.map((row) => ({ id: row.subject_id, name: row.subject_name ?? '' }))
}

export function invalidateClassSubjectsCache(classId?: number | string): void {
  if (classId == null) {
    globalGeneration += 1
    inFlight.clear()
    storeState = { ...storeState, cache: {} }
  } else {
    const key = String(classId)
    keyGenerations.set(key, currentKeyGeneration(key) + 1)
    const nextCache = { ...storeState.cache }
    delete nextCache[key]
    inFlight.delete(key)
    storeState = { ...storeState, cache: nextCache }
  }
  notify()
}

export function writeClassSubjectsCache(
  classId: number | string,
  rows: ClassSubject[],
): void {
  if (!classId) return
  const key = String(classId)
  keyGenerations.set(key, currentKeyGeneration(key) + 1)
  writeEntry(key, rows)
}

function ensureClassSubjectsImpl(
  classId: number | string | null | undefined,
): Promise<ClassSubject[]> {
  if (!classId) return Promise.resolve([])
  const key = String(classId)
  if (Object.prototype.hasOwnProperty.call(storeState.cache, key)) {
    return Promise.resolve(storeState.cache[key])
  }
  const pending = inFlight.get(key)
  if (pending) return pending

  const capturedGlobalGen = globalGeneration
  const capturedKeyGen = currentKeyGeneration(key)
  const isCurrentGeneration = () =>
    globalGeneration === capturedGlobalGen && currentKeyGeneration(key) === capturedKeyGen

  storeState = { ...storeState, loadingCount: storeState.loadingCount + 1 }
  notify()

  const request = getClassSubjects(classId)
    .then((rows) => {
      const list = Array.isArray(rows) ? rows : []
      if (isCurrentGeneration()) writeEntry(key, list)
      return list
    })
    .catch(() => {
      // Legacy composable semantics: cache [] on error and resolve [] without throwing,
      // but never overwrite newer cache data from a stale failed request.
      if (isCurrentGeneration()) writeEntry(key, [])
      return []
    })
    .finally(() => {
      if (inFlight.get(key) === request) {
        inFlight.delete(key)
      }
      storeState = {
        ...storeState,
        loadingCount: Math.max(0, storeState.loadingCount - 1),
      }
      notify()
    })

  inFlight.set(key, request)
  return request
}

function resolveSubjectsSource(source: SubjectsSource): readonly SubjectOption[] {
  if (typeof source === 'function') return source() ?? []
  if (Array.isArray(source)) return source
  return (source as { current?: readonly SubjectOption[] | null }).current ?? []
}

/**
 * React counterpart of the legacy class-subjects composable.
 * - Module-level cache shared across all hook instances (keyed by stringified classId).
 * - `ensureClassSubjects` fetches once per class (deduping in-flight requests), caches `[]` on
 *   failure, never rejects, and returns `[]` for falsy classId without an HTTP request.
 *   Because failures cache `[]` (indistinguishable from an empty assignment list), retrying or
 *   refreshing on re-entry MUST call `invalidateClassSubjectsCache(classId)` before `ensureClassSubjects`
 *   and must NOT infer "no subjects configured" from `[]` alone. Logout cleanup across accounts is
 *   scheduled for Task 15 (authStore).
 * - `scoreSubjectsFor` / `teachingSubjectsFor` / `classSubjectsFor` always read the latest module
 *   `storeState.cache` (even when a stale closure reference from an earlier render is invoked);
 *   `scoreSubjectsFor(classId)` maps rows with `is_score_related` to `{ id, name }`, and returns a copy
 *   of the fallback `subjectsSource` when `classId` is falsy.
 */
export function useClassSubjects(subjectsSource: SubjectsSource): UseClassSubjectsResult {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  const ensureClassSubjects = useCallback(
    (classId: number | string | null | undefined) => ensureClassSubjectsImpl(classId),
    [],
  )

  const invalidateClassSubjects = useCallback((classId?: number | string) => {
    invalidateClassSubjectsCache(classId)
  }, [])

  const scoreSubjectsFor = useCallback(
    (classId: number | string | null | undefined): SubjectOption[] => {
      if (!classId) return [...resolveSubjectsSource(subjectsSource)]
      const rows = storeState.cache[String(classId)] ?? []
      return toSubjectOptions(filterScoreRelatedClassSubjects(rows))
    },
    [state.cache, subjectsSource],
  )

  const teachingSubjectsFor = useCallback(
    (classId: number | string | null | undefined): SubjectOption[] => {
      if (!classId) return [...resolveSubjectsSource(subjectsSource)]
      const rows = storeState.cache[String(classId)] ?? []
      return toSubjectOptions(filterTeachingClassSubjects(rows))
    },
    [state.cache, subjectsSource],
  )

  const classSubjectsFor = useCallback(
    (classId: number | string | null | undefined): ClassSubject[] => {
      if (!classId) return []
      return storeState.cache[String(classId)] ?? []
    },
    [state.cache],
  )

  return useMemo(
    () => ({
      classSubjectsCache: state.cache,
      loading: state.loadingCount > 0,
      ensureClassSubjects,
      scoreSubjectsFor,
      teachingSubjectsFor,
      classSubjectsFor,
      invalidateClassSubjects,
    }),
    [
      state.cache,
      state.loadingCount,
      ensureClassSubjects,
      scoreSubjectsFor,
      teachingSubjectsFor,
      classSubjectsFor,
      invalidateClassSubjects,
    ],
  )
}
