import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { apiClient } from './apiClient'
import { useAuthStore, type SystemSettings, type UserInfo } from './authStore'
import { routeAccessDecision } from './guards'
import { ProtectedRoute } from './router'

const ALL_KEYS = ['token', 'user', 'system_settings', 'hidden_pages'] as const

function resetStoreState(): void {
  useAuthStore.setState({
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
}

describe('useAuthStore', () => {
  let originalTitle: string

  beforeEach(() => {
    originalTitle = document.title
    localStorage.clear()
    resetStoreState()
    document.title = 'Initial Title'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    resetStoreState()
    document.title = originalTitle
  })

  it('hydrates initial state from localStorage and guards corrupted JSON values', async () => {
    localStorage.setItem('token', 'stored-token')
    localStorage.setItem('user', '{corrupted json')
    localStorage.setItem('system_settings', '{"system_name":"Cached School","')
    localStorage.setItem('hidden_pages', 'not-an-array-json[')

    vi.resetModules()
    const mod = await import('./authStore')
    const state = mod.useAuthStore.getState()
    expect(state.token).toBe('stored-token')
    expect(state.userInfo).toBeNull()
    expect(state.systemSettings).toBeNull()
    expect(Array.isArray(state.hiddenPages)).toBe(true)
    expect(state.pageAccessLoaded).toBe(true)

    localStorage.setItem('hidden_pages', '["/scores"]')
    vi.resetModules()
    const mod2 = await import('./authStore')
    expect(mod2.useAuthStore.getState().hiddenPages).toEqual(['/scores'])
    expect(mod2.useAuthStore.getState().pageAccessLoaded).toBe(true)

    localStorage.clear()
    vi.resetModules()
    const mod3 = await import('./authStore')
    expect(mod3.useAuthStore.getState().token).toBe('')
    expect(mod3.useAuthStore.getState().hiddenPages).toEqual([])
    expect(mod3.useAuthStore.getState().pageAccessLoaded).toBe(false)
    expect(mod3.useAuthStore.getState().isLoggedIn).toBe(false)
  })

  it('login posts FormData to /auth/login, puts token in localStorage for Bearer before /auth/me, fetches settings and page access and returns userData', async () => {
    const userData: UserInfo = {
      id: 1,
      username: 'admin',
      real_name: '管理员',
      role: 'admin',
    }
    const settings: SystemSettings = { system_name: '思源班级', system_logo: 'data:image/png;base64,x' }

    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValue({ access_token: 'tok-login-123' } as never)

    let tokenSeenDuringMe: string | null = null
    const getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/auth/me') {
        tokenSeenDuringMe = localStorage.getItem('token')
        return userData as never
      }
      if (url === '/settings/public') {
        return settings as never
      }
      if (url === '/page-access/my') {
        return { hidden_pages: ['/scores'] } as never
      }
      throw new Error(`Unexpected GET ${url}`)
    })

    const returned = await useAuthStore.getState().login('teacher1', '123456')

    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(postSpy.mock.calls[0][0]).toBe('/auth/login')
    const formData = postSpy.mock.calls[0][1] as FormData
    expect(formData).toBeInstanceOf(FormData)
    expect(formData.get('username')).toBe('teacher1')
    expect(formData.get('password')).toBe('123456')

    expect(tokenSeenDuringMe).toBe('tok-login-123')
    expect(getSpy.mock.calls.map((c) => c[0])).toEqual([
      '/auth/me',
      '/settings/public',
      '/page-access/my',
    ])

    expect(localStorage.getItem('token')).toBe('tok-login-123')
    expect(JSON.parse(localStorage.getItem('user') ?? 'null')).toEqual(userData)
    expect(JSON.parse(localStorage.getItem('system_settings') ?? 'null')).toEqual(settings)
    expect(JSON.parse(localStorage.getItem('hidden_pages') ?? 'null')).toEqual(['/scores'])

    const state = useAuthStore.getState()
    expect(returned).toEqual(userData)
    expect(state.token).toBe('tok-login-123')
    expect(state.userInfo).toEqual(userData)
    expect(state.systemSettings).toEqual(settings)
    expect(state.hiddenPages).toEqual(['/scores'])
    expect(state.pageAccessLoaded).toBe(true)
    expect(state.isLoggedIn).toBe(true)
    expect(state.isAdmin).toBe(true)
    expect(state.isClassTeacher).toBe(false)
    expect(state.isTeacher).toBe(false)
    expect(document.title).toBe('思源班级')
  })

  it('fetchSystemSettings assigns unwrapped body directly, persists it, updates document.title and swallows failures', async () => {
    const body = { system_name: '新系统标题', use_bing_background: true }
    vi.spyOn(apiClient, 'get').mockResolvedValueOnce(body as never)

    await useAuthStore.getState().fetchSystemSettings()
    expect(useAuthStore.getState().systemSettings).toEqual(body)
    expect((useAuthStore.getState().systemSettings as Record<string, unknown>).data).toBeUndefined()
    expect(JSON.parse(localStorage.getItem('system_settings') ?? 'null')).toEqual(body)
    expect(document.title).toBe('新系统标题')

    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ system_name: '' } as never)
    await useAuthStore.getState().fetchSystemSettings()
    expect(document.title).toBe('新系统标题')

    vi.spyOn(apiClient, 'get').mockRejectedValueOnce(new Error('network down'))
    await expect(useAuthStore.getState().fetchSystemSettings()).resolves.toBeUndefined()
  })

  it('fetchPageAccess stores hidden_pages, sets pageAccessLoaded in finally and never throws on error', async () => {
    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ hidden_pages: ['/logs', '/points'] } as never)
    await useAuthStore.getState().fetchPageAccess()
    expect(useAuthStore.getState().hiddenPages).toEqual(['/logs', '/points'])
    expect(localStorage.getItem('hidden_pages')).toBe(JSON.stringify(['/logs', '/points']))
    expect(useAuthStore.getState().pageAccessLoaded).toBe(true)
    expect(useAuthStore.getState().isPageVisible('/logs')).toBe(false)
    expect(useAuthStore.getState().isPageVisible('/scores')).toBe(true)

    useAuthStore.setState({ pageAccessLoaded: false })
    vi.spyOn(apiClient, 'get').mockRejectedValueOnce(new Error('403'))
    await expect(useAuthStore.getState().fetchPageAccess()).resolves.toBeUndefined()
    expect(useAuthStore.getState().pageAccessLoaded).toBe(true)

    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({} as never)
    await useAuthStore.getState().fetchPageAccess()
    expect(useAuthStore.getState().hiddenPages).toEqual([])
  })

  it('setUserInfo syncs user state, role booleans and localStorage', () => {
    useAuthStore.getState().setUserInfo({
      id: 5,
      username: 'ct',
      real_name: '班主任甲',
      role: 'class_teacher',
      class_id: 12,
    })
    let state = useAuthStore.getState()
    expect(state.isClassTeacher).toBe(true)
    expect(state.isAdmin).toBe(false)
    expect(state.isTeacher).toBe(false)
    expect(state.classId).toBe(12)
    expect(JSON.parse(localStorage.getItem('user') ?? 'null')?.username).toBe('ct')

    useAuthStore.getState().setUserInfo({ id: 6, username: 't2', role: 'teacher' })
    state = useAuthStore.getState()
    expect(state.isTeacher).toBe(true)
    expect(state.isClassTeacher).toBe(false)
    expect(state.isAdmin).toBe(false)
  })

  it('logout removes all 4 localStorage keys and resets all state including pageAccessLoaded and flags', () => {
    for (const key of ALL_KEYS) {
      localStorage.setItem(key, '{"x":1}')
    }
    useAuthStore.setState({
      token: 'tok',
      userInfo: { role: 'admin' },
      systemSettings: { system_name: 'X' },
      hiddenPages: ['/scores'],
      pageAccessLoaded: true,
      isLoggedIn: true,
      isAdmin: true,
      isClassTeacher: true,
      isTeacher: true,
      classId: 3,
    })

    useAuthStore.getState().logout()

    for (const key of ALL_KEYS) {
      expect(localStorage.getItem(key)).toBeNull()
    }
    const state = useAuthStore.getState()
    expect(state.token).toBe('')
    expect(state.userInfo).toBeNull()
    expect(state.systemSettings).toBeNull()
    expect(state.hiddenPages).toEqual([])
    expect(state.pageAccessLoaded).toBe(false)
    expect(state.isLoggedIn).toBe(false)
    expect(state.isAdmin).toBe(false)
    expect(state.isClassTeacher).toBe(false)
    expect(state.isTeacher).toBe(false)
  })

  it('logout invalidates module-level class subjects cache via dynamic import without static cycle', async () => {
    const m = await import('../features/subjects/useClassSubjects')
    const { renderHook } = await import('@testing-library/react')
    m.writeClassSubjectsCache(12, [{ id: 1, class_id: 12, subject_id: 1, subject_name: '语文' } as never])
    const { result, unmount } = renderHook(() => m.useClassSubjects([]))
    expect(result.current.classSubjectsCache['12']).toHaveLength(1)

    act(() => {
      useAuthStore.getState().logout()
    })
    await act(async () => {
      await vi.dynamicImportSettled()
    })

    expect(result.current.classSubjectsCache).toEqual({})
    unmount()
  })

  it('login keeps zustand token empty while /auth/me is pending so /login ProtectedRoute does not redirect early, then commits atomically', async () => {
    const userData: UserInfo = {
      id: 7,
      username: 'ct1',
      real_name: '班主任一',
      role: 'class_teacher',
      class_id: 3,
    }
    const meDeferred = deferred<UserInfo>()
    const meCalled = deferred<void>()
    let tokenInLocalStorageDuringMe: string | null = null

    vi.spyOn(apiClient, 'post').mockResolvedValue({ access_token: 'tok-atomic-1' } as never)
    vi.spyOn(apiClient, 'get').mockImplementation(((url: string) => {
      if (url === '/auth/me') {
        tokenInLocalStorageDuringMe = localStorage.getItem('token')
        meCalled.resolve()
        return meDeferred.promise as Promise<never>
      }
      if (url === '/settings/public') {
        return Promise.resolve({ system_name: '原子学校' } as never)
      }
      if (url === '/page-access/my') {
        return Promise.resolve({ hidden_pages: [] } as never)
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`))
    }) as never)

    render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/login'] },
        createElement(
          Routes,
          null,
          createElement(Route, {
            path: '/login',
            element: createElement(ProtectedRoute, {
              children: createElement(
                'div',
                { 'data-testid': 'login-placeholder' },
                'login-form-still-mounted',
              ),
            }),
          }),
          createElement(Route, {
            path: '/',
            element: createElement('div', { 'data-testid': 'home-placeholder' }, 'home-layout-stub'),
          }),
        ),
      ),
    )

    const observedStates: Array<{ token: string; userInfo: UserInfo | null }> = []
    const unsubscribe = useAuthStore.subscribe((state) => {
      observedStates.push({ token: state.token, userInfo: state.userInfo })
    })

    let loginPromise!: Promise<UserInfo>
    try {
      await act(async () => {
        loginPromise = useAuthStore.getState().login('ct1', 'secret123')
        await meCalled.promise
      })

      // While /auth/me is still pending: localStorage has token for Bearer, zustand is NOT logged in yet.
      expect(localStorage.getItem('token')).toBe('tok-atomic-1')
      expect(tokenInLocalStorageDuringMe).toBe('tok-atomic-1')
      expect(useAuthStore.getState().token).toBe('')
      expect(useAuthStore.getState().isLoggedIn).toBe(false)
      expect(useAuthStore.getState().userInfo).toBeNull()
      expect(
        routeAccessDecision({
          path: '/login',
          isLoggedIn: useAuthStore.getState().isLoggedIn,
          isAdmin: useAuthStore.getState().isAdmin,
          pageAccessLoaded: useAuthStore.getState().pageAccessLoaded,
          hiddenPages: useAuthStore.getState().hiddenPages,
        }),
      ).toBeNull()
      expect(screen.getByTestId('login-placeholder').textContent).toBe('login-form-still-mounted')
      expect(screen.queryByTestId('home-placeholder')).toBeNull()

      await act(async () => {
        meDeferred.resolve(userData)
        await loginPromise
      })

      const state = useAuthStore.getState()
      expect(state.token).toBe('tok-atomic-1')
      expect(state.userInfo).toEqual(userData)
      expect(state.isLoggedIn).toBe(true)
      expect(state.isClassTeacher).toBe(true)
      expect(state.isAdmin).toBe(false)
      expect(state.isTeacher).toBe(false)
      expect(state.classId).toBe(3)
      expect(localStorage.getItem('token')).toBe('tok-atomic-1')
      expect(JSON.parse(localStorage.getItem('user') ?? 'null')).toEqual(userData)
      expect(JSON.parse(localStorage.getItem('system_settings') ?? 'null')).toEqual({
        system_name: '原子学校',
      })

      // Atomicity: no intermediate store emission ever exposed new token with old/null userInfo.
      const statesWithNewToken = observedStates.filter((s) => s.token === 'tok-atomic-1')
      expect(statesWithNewToken.length).toBeGreaterThan(0)
      for (const s of statesWithNewToken) {
        expect(s.userInfo).toEqual(userData)
      }

      // Once login completes, guard & LoginPage navigate('/') are both compatible.
      expect(screen.queryByTestId('login-placeholder')).toBeNull()
      expect(screen.getByTestId('home-placeholder')).toBeTruthy()
    } finally {
      unsubscribe()
    }
  })

  it('login rolls back cleanly when /auth/me rejects with no prior session (clears new token everywhere, restores isLoggedIn=false)', async () => {
    const meError = new Error('me endpoint unavailable')
    const getSpy = vi.spyOn(apiClient, 'get').mockImplementation(((url: string) => {
      if (url === '/auth/me') return Promise.reject(meError)
      return Promise.resolve({} as never)
    }) as never)
    vi.spyOn(apiClient, 'post').mockResolvedValue({ access_token: 'tok-should-not-stick' } as never)

    await act(async () => {
      await expect(useAuthStore.getState().login('nobody', 'bad')).rejects.toBe(meError)
    })

    expect(localStorage.getItem('token')).toBeNull()
    expect(localStorage.getItem('user')).toBeNull()
    const state = useAuthStore.getState()
    expect(state.token).toBe('')
    expect(state.userInfo).toBeNull()
    expect(state.isLoggedIn).toBe(false)
    expect(state.isAdmin).toBe(false)
    expect(state.isClassTeacher).toBe(false)
    expect(state.isTeacher).toBe(false)
    expect(getSpy.mock.calls.map((c) => c[0])).toEqual(['/auth/me'])
  })

  it('login restores prior token/localStorage and prior zustand session when /auth/me rejects while a previous session existed', async () => {
    const priorUser: UserInfo = { id: 9, username: 'oldTeacher', role: 'teacher' }
    localStorage.setItem('token', 'tok-prior-valid')
    localStorage.setItem('user', JSON.stringify(priorUser))
    useAuthStore.setState({
      token: 'tok-prior-valid',
      userInfo: priorUser,
      isLoggedIn: true,
      isTeacher: true,
    })

    const meError = new Error('401 on /auth/me')
    vi.spyOn(apiClient, 'post').mockResolvedValue({ access_token: 'tok-new-bad' } as never)
    vi.spyOn(apiClient, 'get').mockImplementation(((url: string) => {
      if (url === '/auth/me') return Promise.reject(meError)
      return Promise.resolve({} as never)
    }) as never)

    await act(async () => {
      await expect(useAuthStore.getState().login('someoneElse', 'pw')).rejects.toBe(meError)
    })

    expect(localStorage.getItem('token')).toBe('tok-prior-valid')
    expect(JSON.parse(localStorage.getItem('user') ?? 'null')).toEqual(priorUser)
    const state = useAuthStore.getState()
    expect(state.token).toBe('tok-prior-valid')
    expect(state.userInfo).toEqual(priorUser)
    expect(state.isLoggedIn).toBe(true)
    expect(state.isTeacher).toBe(true)
    expect(state.isAdmin).toBe(false)
  })
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
