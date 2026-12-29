import type { SavedStudentSearch } from './types'

export const STUDENT_SEARCHES_STORAGE_KEY = 'studentSearches'

export function readSavedSearches(): SavedStudentSearch[] {
  try {
    const raw = localStorage.getItem(STUDENT_SEARCHES_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is SavedStudentSearch =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
    )
  } catch {
    return []
  }
}

export function writeSavedSearches(list: SavedStudentSearch[]): void {
  try {
    localStorage.setItem(STUDENT_SEARCHES_STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Ignore storage quota or privacy-mode errors; in-memory state still updates.
  }
}
