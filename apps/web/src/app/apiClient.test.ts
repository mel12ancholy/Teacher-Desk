import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InternalAxiosRequestConfig } from 'axios'
import { toast } from '@teacher-desk/ui'
import { changeAppLocale } from '@teacher-desk/i18n'
import {
  apiClient,
  handleUnauthorized,
  registerUnauthorizedSessionReset,
  resetApiClientRedirectGuard,
} from './apiClient'
import { useAuthStore } from './authStore'

describe('teacher apiClient', () => {
  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
    resetApiClientRedirectGuard()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    localStorage.clear()
    useAuthStore.getState().logout()
    resetApiClientRedirectGuard()
    await changeAppLocale('zh-CN')
  })

  it('handleUnauthorized clears the 4 session keys without toast and redirects unless already on /login', () => {
    for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
      localStorage.setItem(k, 'x')
    }
    const redirect = vi.fn()
    const first = handleUnauthorized({ pathname: '/scores', redirect })
    expect(first).toBe(true)
    expect(redirect).toHaveBeenCalledTimes(1)
    for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
      expect(localStorage.getItem(k)).toBeNull()
    }

    // Already redirecting guard prevents duplicate redirects.
    const second = handleUnauthorized({ pathname: '/classes', redirect })
    expect(second).toBe(false)
    expect(redirect).toHaveBeenCalledTimes(1)

    resetApiClientRedirectGuard()
    const redirect2 = vi.fn()
    expect(handleUnauthorized({ pathname: '/login', redirect: redirect2 })).toBe(false)
    expect(redirect2).not.toHaveBeenCalled()
  })

  it('attaches Bearer token from localStorage and returns unwrapped response.data', async () => {
    localStorage.setItem('token', 'jwt-abc')
    let authHeader: unknown
    const result = await apiClient.get<{ ok: boolean }>('/dashboard/stats', {
      adapter: async (config: InternalAxiosRequestConfig) => {
        authHeader = config.headers?.get?.('Authorization') ?? config.headers?.Authorization
        return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config }
      },
    } as never)
    expect(result).toEqual({ ok: true })
    expect(authHeader).toBe('Bearer jwt-abc')
  })

  it('onError toasts string detail verbatim and localized fallback for 422/network errors', async () => {
    await changeAppLocale('zh-CN')
    const toastSpy = vi.spyOn(toast, 'error').mockImplementation(() => 'toast-id' as never)

    await expect(
      apiClient.get('/scores', {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw {
            message: 'Bad Request',
            config,
            response: { data: { detail: '分数超出满分上限' }, status: 400, statusText: 'Bad Request', headers: {}, config },
          }
        },
      } as never),
    ).rejects.toBeDefined()
    expect(toastSpy).toHaveBeenLastCalledWith('分数超出满分上限')

    await expect(
      apiClient.post('/scores', {}, {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw {
            message: 'Unprocessable',
            config,
            response: { data: { detail: [{ msg: 'field required' }] }, status: 422, statusText: 'Unprocessable', headers: {}, config },
          }
        },
      } as never),
    ).rejects.toBeDefined()
    expect(toastSpy).toHaveBeenLastCalledWith('请求失败，请稍后重试')

    await expect(
      apiClient.get('/scores', {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw { message: 'Network Error', config }
        },
      } as never),
    ).rejects.toBeDefined()
    expect(toastSpy).toHaveBeenLastCalledWith('网络错误，请检查网络连接后重试')

    // Switching language updates fallback toast strings dynamically.
    await changeAppLocale('en-US')
    await expect(
      apiClient.get('/scores', {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw { message: 'Network Error', config }
        },
      } as never),
    ).rejects.toBeDefined()
    expect(toastSpy).toHaveBeenLastCalledWith('Network error. Check your connection and try again.')
  })

  it('handleUnauthorized on non-/login path resets zustand session in memory via authStore registered callback and clears 4 keys', () => {
    useAuthStore.setState({
      token: 'tok-live',
      userInfo: { id: 1, username: 'admin', role: 'admin' },
      systemSettings: { system_name: '缓存学校' },
      hiddenPages: ['/scores'],
      pageAccessLoaded: true,
      isLoggedIn: true,
      isAdmin: true,
      isClassTeacher: false,
      isTeacher: false,
    })
    for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
      localStorage.setItem(k, 'persisted')
    }
    const redirect = vi.fn()

    const result = handleUnauthorized({ pathname: '/scores', redirect })

    expect(result).toBe(true)
    expect(redirect).toHaveBeenCalledTimes(1)
    for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
      expect(localStorage.getItem(k)).toBeNull()
    }
    const state = useAuthStore.getState()
    expect(state.token).toBe('')
    expect(state.userInfo).toBeNull()
    expect(state.systemSettings).toBeNull()
    expect(state.hiddenPages).toEqual([])
    expect(state.pageAccessLoaded).toBe(false)
    expect(state.isLoggedIn).toBe(false)
    expect(state.isAdmin).toBe(false)
  })

  it('handleUnauthorized treats /login trailing-slash variants as already on /login (no redirect, still clears session)', () => {
    for (const pathname of ['/login', '/login/', '/login///']) {
      resetApiClientRedirectGuard()
      useAuthStore.setState({
        token: 'tok-on-login',
        userInfo: { username: 'u' },
        isLoggedIn: true,
      })
      localStorage.setItem('token', 'tok-on-login')
      localStorage.setItem('user', '{"username":"u"}')
      const redirect = vi.fn()

      const result = handleUnauthorized({ pathname, redirect })

      expect(result, pathname).toBe(false)
      expect(redirect, pathname).not.toHaveBeenCalled()
      expect(localStorage.getItem('token'), pathname).toBeNull()
      expect(localStorage.getItem('user'), pathname).toBeNull()
      expect(useAuthStore.getState().token, pathname).toBe('')
      expect(useAuthStore.getState().userInfo, pathname).toBeNull()
    }
  })

  it('registerUnauthorizedSessionReset supports custom callbacks, null fallback to 4-key clear, and reset guard preserves registration', () => {
    const customReset = vi.fn()
    try {
      registerUnauthorizedSessionReset(customReset)
      const redirect = vi.fn()
      resetApiClientRedirectGuard() // must only reset redirect guard, not drop registered callback

      expect(handleUnauthorized({ pathname: '/scores', redirect })).toBe(true)
      expect(customReset).toHaveBeenCalledTimes(1)

      // Unregister -> falls back to clearing the 4 localStorage keys without touching custom callback.
      registerUnauthorizedSessionReset(null)
      for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
        localStorage.setItem(k, 'fallback')
      }
      resetApiClientRedirectGuard()
      expect(handleUnauthorized({ pathname: '/classes', redirect })).toBe(true)
      expect(customReset).toHaveBeenCalledTimes(1)
      for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
        expect(localStorage.getItem(k)).toBeNull()
      }
    } finally {
      registerUnauthorizedSessionReset(() => useAuthStore.getState().logout())
      useAuthStore.getState().logout()
    }
  })

  it('fresh module graph: authStore module init self-registers logout on apiClient (one-way import, no cycle)', async () => {
    vi.resetModules()
    const freshApi = await import('./apiClient')
    const freshAuth = await import('./authStore')

    freshAuth.useAuthStore.setState({
      token: 'tok-fresh',
      userInfo: { username: 'freshUser', role: 'teacher' },
      isLoggedIn: true,
      isTeacher: true,
    })
    for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
      localStorage.setItem(k, 'x')
    }
    const redirect = vi.fn()

    expect(freshApi.handleUnauthorized({ pathname: '/dashboard', redirect })).toBe(true)
    expect(redirect).toHaveBeenCalledTimes(1)
    expect(freshAuth.useAuthStore.getState().token).toBe('')
    expect(freshAuth.useAuthStore.getState().userInfo).toBeNull()
    expect(freshAuth.useAuthStore.getState().isLoggedIn).toBe(false)
    expect(freshAuth.useAuthStore.getState().isTeacher).toBe(false)
    for (const k of ['token', 'user', 'system_settings', 'hidden_pages']) {
      expect(localStorage.getItem(k)).toBeNull()
    }
  })
})
