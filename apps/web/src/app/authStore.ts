import { create } from 'zustand'
import { apiClient, registerUnauthorizedSessionReset } from './apiClient'

export interface UserInfo {
  id?: number
  username?: string
  real_name?: string
  role?: string
  class_id?: number | null
  phone?: string
  [key: string]: unknown
}

export interface SystemSettings {
  system_name?: string
  system_logo?: string
  system_intro?: string
  login_background?: string
  copyright?: string
  use_bing_background?: boolean
  [key: string]: unknown
}

export interface PageAccessResponse {
  hidden_pages?: string[]
  [key: string]: unknown
}

interface AuthFlags {
  isLoggedIn: boolean
  isAdmin: boolean
  isClassTeacher: boolean
  isTeacher: boolean
  classId: number | string | null | undefined
}

export interface AuthState {
  token: string
  userInfo: UserInfo | null
  systemSettings: SystemSettings | null
  hiddenPages: string[]
  pageAccessLoaded: boolean
  isLoggedIn: boolean
  isAdmin: boolean
  isClassTeacher: boolean
  isTeacher: boolean
  classId: number | string | null | undefined
  login: (username: string, password: string) => Promise<UserInfo>
  logout: () => void
  fetchPageAccess: () => Promise<void>
  fetchSystemSettings: () => Promise<void>
  setUserInfo: (data: UserInfo | null) => void
  isPageVisible: (path: string) => boolean
}

export const AUTH_STORAGE_KEYS = {
  token: 'token',
  user: 'user',
  systemSettings: 'system_settings',
  hiddenPages: 'hidden_pages',
} as const

function readStorageItem(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorageItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Ignore storage quota / privacy errors; in-memory state still updates.
  }
}

function removeStorageItem(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Ignore storage errors.
  }
}

function safeParseJson<T>(raw: string | null, fallback: T, validate: (value: unknown) => boolean): T {
  if (raw === null) return fallback
  try {
    const parsed: unknown = JSON.parse(raw)
    return validate(parsed) ? (parsed as T) : fallback
  } catch {
    return fallback
  }
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function deriveFlags(token: string, userInfo: UserInfo | null): AuthFlags {
  const role = userInfo?.role
  return {
    isLoggedIn: Boolean(token),
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
    classId: userInfo?.class_id ?? undefined,
  }
}

export function readInitialAuthFields() {
  const token = readStorageItem(AUTH_STORAGE_KEYS.token) || ''
  const userInfo = safeParseJson<UserInfo | null>(
    readStorageItem(AUTH_STORAGE_KEYS.user),
    null,
    isRecord,
  )
  const systemSettings = safeParseJson<SystemSettings | null>(
    readStorageItem(AUTH_STORAGE_KEYS.systemSettings),
    null,
    isRecord,
  )
  const hiddenPages = safeParseJson<string[]>(
    readStorageItem(AUTH_STORAGE_KEYS.hiddenPages),
    [],
    isStringArray,
  )
  let pageAccessLoaded = false
  try {
    pageAccessLoaded = localStorage.getItem(AUTH_STORAGE_KEYS.hiddenPages) !== null
  } catch {
    pageAccessLoaded = false
  }
  return {
    token,
    userInfo,
    systemSettings,
    hiddenPages,
    pageAccessLoaded,
    ...deriveFlags(token, userInfo),
  }
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  ...readInitialAuthFields(),

  isPageVisible: (path: string) => !get().hiddenPages.includes(path),

  login: async (username: string, password: string) => {
    const formData = new FormData()
    formData.append('username', username)
    formData.append('password', password)

    const data = await apiClient.post<{ access_token: string }>('/auth/login', formData)
    const accessToken = data.access_token
    const priorToken = get().token

    // Write only localStorage before /auth/me so the request carries Bearer while reactive zustand
    // token stays unchanged (otherwise /login's ProtectedRoute redirects to '/' before hydration).
    writeStorageItem(AUTH_STORAGE_KEYS.token, accessToken)

    let userData: UserInfo
    try {
      userData = await apiClient.get<UserInfo>('/auth/me')
    } catch (err) {
      // Restore the prior session on failure (clean logged-out state when there was no prior token).
      if (priorToken) {
        writeStorageItem(AUTH_STORAGE_KEYS.token, priorToken)
        set((state) => ({
          token: priorToken,
          ...deriveFlags(priorToken, state.userInfo),
        }))
      } else {
        removeStorageItem(AUTH_STORAGE_KEYS.token)
        set({
          token: '',
          userInfo: null,
          ...deriveFlags('', null),
        })
      }
      throw err
    }

    // Atomic commit: token, userInfo and derived flags update in a single store notification.
    set({
      token: accessToken,
      userInfo: userData,
      ...deriveFlags(accessToken, userData),
    })
    writeStorageItem(AUTH_STORAGE_KEYS.user, JSON.stringify(userData))

    await get().fetchSystemSettings()
    await get().fetchPageAccess()

    return userData
  },

  fetchSystemSettings: async () => {
    try {
      // HttpClient already unwraps response.data: `res` IS the settings body, not AxiosResponse.
      const res = await apiClient.get<SystemSettings>('/settings/public')
      if (isRecord(res)) {
        set({ systemSettings: res })
        writeStorageItem(AUTH_STORAGE_KEYS.systemSettings, JSON.stringify(res))
        if (
          typeof document !== 'undefined' &&
          typeof res.system_name === 'string' &&
          res.system_name.trim() !== ''
        ) {
          document.title = res.system_name
        }
      }
    } catch {
      // Keep cached settings on failure; HTTP interceptor already surfaced toast via onError.
    }
  },

  fetchPageAccess: async () => {
    try {
      const res = await apiClient.get<PageAccessResponse | null>('/page-access/my')
      const hiddenPages =
        res && Array.isArray(res.hidden_pages) ? res.hidden_pages : []
      set({ hiddenPages })
      writeStorageItem(AUTH_STORAGE_KEYS.hiddenPages, JSON.stringify(hiddenPages))
    } catch {
      // Keep existing hiddenPages on failure.
    } finally {
      set({ pageAccessLoaded: true })
    }
  },

  setUserInfo: (data: UserInfo | null) => {
    set((state) => ({
      userInfo: data,
      ...deriveFlags(state.token, data),
    }))
    if (data === null) {
      removeStorageItem(AUTH_STORAGE_KEYS.user)
    } else {
      writeStorageItem(AUTH_STORAGE_KEYS.user, JSON.stringify(data))
    }
  },

  logout: () => {
    removeStorageItem(AUTH_STORAGE_KEYS.token)
    removeStorageItem(AUTH_STORAGE_KEYS.user)
    removeStorageItem(AUTH_STORAGE_KEYS.systemSettings)
    removeStorageItem(AUTH_STORAGE_KEYS.hiddenPages)
    set({
      token: '',
      userInfo: null,
      systemSettings: null,
      hiddenPages: [],
      pageAccessLoaded: false,
      isLoggedIn: false,
      isAdmin: false,
      isClassTeacher: false,
      isTeacher: false,
      classId: undefined,
    })
    // Clear cross-session module-level class-subject cache (manual logout and 401 session reset).
    // Dynamic import avoids a static cycle (useClassSubjects -> feature api -> apiClient -> authStore).
    void import('../features/subjects/useClassSubjects')
      .then((m) => m.invalidateClassSubjectsCache())
      .catch(() => {
        // Non-fatal cache cleanup; in-memory session is already cleared.
      })
  },
}))

// One-way registration: authStore imports apiClient, apiClient never imports authStore.
// logout() performs no HTTP requests, so 401 cleanup cannot recurse.
registerUnauthorizedSessionReset(() => {
  useAuthStore.getState().logout()
})
