import { createHttpClient, type HttpClient } from '@teacher-desk/shared'
import { toast } from '@teacher-desk/ui'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'

const SESSION_STORAGE_KEYS = ['token', 'user', 'system_settings', 'hidden_pages'] as const

let unauthorizedRedirectInFlight = false
let unauthorizedSessionReset: (() => void) | null = null

/**
 * Registers a session reset callback (authStore registers `logout` on module init) so 401 cleanup
 * clears in-memory zustand state as well as localStorage without a circular import.
 * Pass `null` to unregister (falls back to clearing only the 4 session localStorage keys).
 */
export function registerUnauthorizedSessionReset(fn: (() => void) | null): void {
  unauthorizedSessionReset = fn
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function clearSessionStorage(): void {
  const storage = safeLocalStorage()
  if (!storage) return
  for (const key of SESSION_STORAGE_KEYS) {
    try {
      storage.removeItem(key)
    } catch {
      // Ignore storage write errors; redirect still proceeds.
    }
  }
}

function defaultLoginRedirect(): void {
  if (typeof window === 'undefined') return
  try {
    window.location.assign('/login')
  } catch {
    try {
      window.history.replaceState(null, '', '/login')
    } catch {
      // Last-resort fallback ignored in restricted environments.
    }
  }
}

/**
 * 401 session cleanup + redirect helper (never shows a toast).
 * Pass `{ redirect, pathname }` in tests to avoid real jsdom navigation.
 */
export function handleUnauthorized(options?: {
  pathname?: string
  redirect?: () => void
}): boolean {
  if (unauthorizedSessionReset) {
    try {
      unauthorizedSessionReset()
    } catch {
      clearSessionStorage()
    }
  } else {
    clearSessionStorage()
  }
  if (unauthorizedRedirectInFlight) return false
  const pathname =
    options?.pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '')
  if (pathname.replace(/\/+$/, '') === '/login') return false
  unauthorizedRedirectInFlight = true
  const redirect = options?.redirect ?? defaultLoginRedirect
  redirect()
  return true
}

/**
 * Test helper: resets only the in-flight redirect guard flag.
 * Preserves any registered session reset callback (use registerUnauthorizedSessionReset(null) to unregister).
 */
export function resetApiClientRedirectGuard(): void {
  unauthorizedRedirectInFlight = false
}

export const apiClient: HttpClient = createHttpClient({
  baseURL: '/api',
  timeout: 10000,
  getToken: () => {
    try {
      return safeLocalStorage()?.getItem('token') ?? null
    } catch {
      return null
    }
  },
  onUnauthorized: () => {
    handleUnauthorized()
  },
  onError: (message) => {
    ensureI18nInitialized()
    let text = message
    // createHttpClient uses 'Request failed' / 'Network error' fallbacks when detail is absent;
    // map those two sentinels to localized common strings at toast time (so locale switches apply).
    if (!text || text === 'Request failed') {
      text = i18n.t('common:requestFailed')
    } else if (text === 'Network error') {
      text = i18n.t('common:networkError')
    }
    toast.error(text)
  },
})

export default apiClient
