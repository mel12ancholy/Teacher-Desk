import { useCallback, useEffect, useRef, useState } from 'react'
import { listClassSubjects } from '../api'
import { filterScoreRelatedSubjectOptions } from '../logic'
import type { SubjectOption } from '../types'

/**
 * Instance-scoped cache of per-class score-related subjects (is_score_related=true).
 * Kept local to this feature so tests never share module-level cache and sibling slices
 * are not coupled. Reads `allSubjects` via a ref to enrich names/full_score.
 */
export function useScoreSubjects(allSubjects: ReadonlyArray<SubjectOption>) {
  const allSubjectsRef = useRef<ReadonlyArray<SubjectOption>>(allSubjects)
  allSubjectsRef.current = allSubjects

  const cacheRef = useRef<Record<string, SubjectOption[]>>({})
  const inFlightRef = useRef<Map<string, Promise<SubjectOption[]>>>(new Map())
  const [cache, setCache] = useState<Record<string, SubjectOption[]>>({})

  const ensureClassScoreSubjects = useCallback(
    (classId: number | string | null | undefined): Promise<SubjectOption[]> => {
      if (classId === null || classId === undefined || classId === '') {
        return Promise.resolve([])
      }
      const key = String(classId)
      if (Object.prototype.hasOwnProperty.call(cacheRef.current, key)) {
        return Promise.resolve(cacheRef.current[key])
      }
      const pending = inFlightRef.current.get(key)
      if (pending) return pending

      const request = listClassSubjects(Number(classId))
        .then((rows) => {
          const options = filterScoreRelatedSubjectOptions(
            Array.isArray(rows) ? rows : [],
            allSubjectsRef.current,
          )
          cacheRef.current = { ...cacheRef.current, [key]: options }
          setCache(cacheRef.current)
          return options
        })
        .catch((err: unknown) => {
          // Do not cache failures as [] so callers can retry; surface the rejection to callers.
          throw err
        })
        .finally(() => {
          if (inFlightRef.current.get(key) === request) {
            inFlightRef.current.delete(key)
          }
        })

      inFlightRef.current.set(key, request)
      return request
    },
    [],
  )

  useEffect(() => {
    const keys = Object.keys(cacheRef.current)
    if (keys.length === 0) return
    let changed = false
    const next: Record<string, SubjectOption[]> = {}
    for (const key of keys) {
      next[key] = cacheRef.current[key].map((option) => {
        const base = allSubjects.find((s) => s.id === option.id)
        const name = base?.name || option.name
        const fullScore = base?.full_score ?? null
        if (name !== option.name || fullScore !== option.full_score) {
          changed = true
        }
        return { id: option.id, name, full_score: fullScore }
      })
    }
    if (changed) {
      cacheRef.current = next
      setCache(next)
    }
  }, [allSubjects])

  const scoreSubjectsFor = useCallback(
    (classId: number | string | null | undefined): SubjectOption[] => {
      if (classId === null || classId === undefined || classId === '') {
        return allSubjectsRef.current.map((s) => ({
          id: s.id,
          name: s.name,
          full_score: s.full_score ?? null,
        }))
      }
      const cached = cacheRef.current[String(classId)]
      return cached ? [...cached] : []
    },
    [],
  )

  const invalidateClassScoreSubjects = useCallback((classId?: number | null) => {
    if (classId === undefined || classId === null) {
      cacheRef.current = {}
    } else {
      const next = { ...cacheRef.current }
      delete next[String(classId)]
      cacheRef.current = next
    }
    setCache(cacheRef.current)
  }, [])

  return {
    cache,
    ensureClassScoreSubjects,
    scoreSubjectsFor,
    invalidateClassScoreSubjects,
  }
}
