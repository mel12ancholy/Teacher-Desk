/** Legacy parent-portal localStorage session keys written on bind / cleared on exit. */
export const PARENT_AUTH_STORAGE_KEYS = [
  'parent_code',
  'student_name',
  'class_name',
  'student_id',
  'class_id',
] as const

/** Exact 4 legacy `meta.requiresAuth` parent routes (`/login` and `/` are public). */
export const PARENT_PROTECTED_PATHS: readonly string[] = [
  '/home',
  '/scores',
  '/homework',
  '/notifications',
]

export function stripParentQueryAndHash(path: string): string {
  return String(path ?? '').split('#')[0].split('?')[0]
}

/**
 * Pure port of legacy parent-portal router.beforeEach:
 * only routes with meta.requiresAuth require `parent_code`; `/login` never redirects
 * even when a credential already exists.
 */
export function parentAccessDecision(pathname: string, hasCredential: boolean): string | null {
  const cleanPath = stripParentQueryAndHash(pathname)
  if (PARENT_PROTECTED_PATHS.includes(cleanPath) && !hasCredential) {
    return '/login'
  }
  return null
}

export function readParentCode(): string | null {
  try {
    return localStorage.getItem('parent_code')
  } catch {
    return null
  }
}

/** Removes only the 5 parent session keys, preserving `app_locale` and unrelated storage. */
export function clearParentSession(): void {
  for (const key of PARENT_AUTH_STORAGE_KEYS) {
    try {
      localStorage.removeItem(key)
    } catch {
      // Ignore storage access errors (e.g. privacy mode).
    }
  }
}
