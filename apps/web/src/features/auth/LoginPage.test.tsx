import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { toast } from '@teacher-desk/ui'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import LoginPage from './LoginPage'
import { DEFAULT_BING_BACKGROUND_URL } from './api'
import zhAuth from '../../../../../packages/i18n/src/locales/zh-CN/auth.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'

const PUBLIC_SETTINGS = {
  system_name: '阳光班级系统',
  system_logo: 'https://example.com/logo.png',
  system_intro: '现代化班级管理平台',
  login_background: '',
  copyright: '© 2026 Sunshine',
  use_bing_background: true,
}

function mockPublicEndpoints(options?: {
  settings?: typeof PUBLIC_SETTINGS
  bing?: { url: string } | Error
}) {
  const settings = options?.settings ?? PUBLIC_SETTINGS
  return vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/settings/public') return settings as never
      if (url === '/bing-background') {
        if (options?.bing instanceof Error) throw options.bing
        return (options?.bing ?? { url: 'https://bing.example/daily.jpg' }) as never
      }
      if (url === '/auth/me') {
        return { id: 1, username: 'admin', real_name: '管理员', role: 'admin', is_active: true } as never
      }
      if (url === '/page-access/my') {
        return { role: 'admin', hidden_pages: [] } as never
      }
      throw new Error(`Unexpected GET ${url}`)
  })
}

function renderLogin(route = '/login') {
  return renderWithProviders(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<div data-testid="home-landing">HOME_LANDING</div>} />
    </Routes>,
    { route, locale: 'zh-CN' },
  )
}

describe('LoginPage', () => {
  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
    vi.spyOn(toast, 'success').mockImplementation(() => '')
    vi.spyOn(toast, 'error').mockImplementation(() => '')
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
    localStorage.clear()
  })

  it('loads public settings and Bing background, rendering system name, logo, intro and copyright', async () => {
    mockPublicEndpoints()
    renderLogin()

    expect(await screen.findByText(PUBLIC_SETTINGS.system_name)).toBeInTheDocument()
    expect(screen.getByText(PUBLIC_SETTINGS.system_intro)).toBeInTheDocument()
    expect(screen.getByText(PUBLIC_SETTINGS.copyright)).toBeInTheDocument()
    expect(screen.getByText(zhAuth.defaultAccountTip)).toBeInTheDocument()
    const logo = screen.getByRole('img')
    expect(logo).toHaveAttribute('src', PUBLIC_SETTINGS.system_logo)

    await waitFor(() => {
      const container = screen.getByTestId('login-container')
      expect(container.style.backgroundImage).toContain('https://bing.example/daily.jpg')
    })
    expect(document.title).toBe(PUBLIC_SETTINGS.system_name)
  })

  it('falls back to default Bing wallpaper when bing-background request fails and use_bing_background is true', async () => {
    mockPublicEndpoints({ bing: new Error('bing offline') })
    renderLogin()

    await waitFor(() => {
      const container = screen.getByTestId('login-container')
      expect(container.style.backgroundImage).toContain(DEFAULT_BING_BACKGROUND_URL)
    })
    // Settings failure/success toast behavior stays with interceptor; page itself never double-toasts errors.
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('uses custom login_background when Bing background is disabled', async () => {
    mockPublicEndpoints({
      settings: { ...PUBLIC_SETTINGS, use_bing_background: false, login_background: 'https://example.com/custom-bg.jpg' },
    })
    renderLogin()

    await waitFor(() => {
      const container = screen.getByTestId('login-container')
      expect(container.style.backgroundImage).toContain('https://example.com/custom-bg.jpg')
    })
  })

  it('validates required username and password without calling login', async () => {
    const getSpy = mockPublicEndpoints()
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ access_token: 'tok' } as never)
    renderLogin()

    fireEvent.click(screen.getByRole('button', { name: zhAuth.signInButton }))

    expect(await screen.findByText(zhAuth.usernameRequired)).toBeInTheDocument()
    expect(screen.getByText(zhAuth.passwordRequired)).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
    expect(screen.queryByTestId('home-landing')).not.toBeInTheDocument()
    expect(getSpy).toHaveBeenCalledWith('/settings/public')
  })

  it('integrates with real authStore.login: posts OAuth2 form, hydrates session and navigates to /', async () => {
    const getSpy = mockPublicEndpoints()
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      access_token: 'jwt-token-123',
      token_type: 'bearer',
    } as never)
    renderLogin('/login')

    fireEvent.change(screen.getByLabelText(zhCommon.username), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(zhCommon.password), { target: { value: 'admin123' } })
    fireEvent.click(screen.getByRole('button', { name: zhAuth.signInButton }))

    await screen.findByTestId('home-landing')

    expect(postSpy).toHaveBeenCalledWith('/auth/login', expect.any(FormData))
    const formData = postSpy.mock.calls[0][1] as FormData
    expect(formData.get('username')).toBe('admin')
    expect(formData.get('password')).toBe('admin123')

    expect(useAuthStore.getState().token).toBe('jwt-token-123')
    expect(useAuthStore.getState().isLoggedIn).toBe(true)
    expect(useAuthStore.getState().isAdmin).toBe(true)
    expect(useAuthStore.getState().userInfo?.username).toBe('admin')
    expect(localStorage.getItem('token')).toBe('jwt-token-123')
    expect(getSpy).toHaveBeenCalledWith('/auth/me')
    expect(toast.success).toHaveBeenCalledWith(zhAuth.loginSuccess)
  })

  it('disables login button with loading state while login is pending', async () => {
    mockPublicEndpoints()
    let resolvePost: ((value: { access_token: string }) => void) | undefined
    const pending = new Promise<{ access_token: string }>((resolve) => {
      resolvePost = resolve
    })
    vi.spyOn(apiClient, 'post').mockReturnValue(pending as never)
    renderLogin('/login')

    fireEvent.change(screen.getByLabelText(zhCommon.username), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(zhCommon.password), { target: { value: 'admin123' } })
    fireEvent.click(screen.getByRole('button', { name: zhAuth.signInButton }))

    const loadingButton = await screen.findByRole('button', { name: zhAuth.signingIn })
    expect(loadingButton).toBeDisabled()
    expect(loadingButton).toHaveAttribute('aria-busy', 'true')

    await act(async () => {
      resolvePost?.({ access_token: 'jwt-token-late' })
      await pending
    })

    await screen.findByTestId('home-landing')
  })

  it('shows inline error alert without double toast or navigation when credentials are rejected', async () => {
    mockPublicEndpoints()
    const authError = { response: { status: 401, data: { detail: 'Incorrect username or password' } } }
    vi.spyOn(apiClient, 'post').mockRejectedValue(authError)
    renderLogin('/login')

    fireEvent.change(screen.getByLabelText(zhCommon.username), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(zhCommon.password), { target: { value: 'wrong-pass' } })
    fireEvent.click(screen.getByRole('button', { name: zhAuth.signInButton }))

    await waitFor(() => {
      const alerts = screen.getAllByRole('alert')
      expect(alerts.some((el) => el.textContent?.includes('Incorrect username or password'))).toBe(true)
    })
    expect(screen.getByText(zhAuth.loginFailed)).toBeInTheDocument()
    expect(screen.queryByTestId('home-landing')).not.toBeInTheDocument()
    expect(useAuthStore.getState().token).toBe('')
    expect(useAuthStore.getState().userInfo).toBeNull()
    expect(localStorage.getItem('token')).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()

    const button = screen.getByRole('button', { name: zhAuth.signInButton })
    expect(button).toBeEnabled()
  })

  it('shows inline loginFailed alert without raw Network Error or timeout message on no-response failure', async () => {
    mockPublicEndpoints()
    vi.spyOn(apiClient, 'post').mockRejectedValue(new Error('Network Error'))
    renderLogin('/login')

    fireEvent.change(screen.getByLabelText(zhCommon.username), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(zhCommon.password), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: zhAuth.signInButton }))

    await screen.findByText(zhAuth.loginFailed)
    const alertEl = screen.getAllByRole('alert').find((el) => el.textContent?.includes(zhAuth.loginFailed))
    expect(alertEl).toBeTruthy()
    expect(alertEl?.textContent).not.toContain('Network Error')
    expect(alertEl?.textContent).not.toContain('timeout of')
    expect(toast.error).not.toHaveBeenCalled()
    expect(screen.queryByTestId('home-landing')).not.toBeInTheDocument()
    expect(useAuthStore.getState().token).toBe('')
  })

  it('stays on /login and cleans session when /auth/me fails during login', async () => {
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/settings/public') return PUBLIC_SETTINGS as never
      if (url === '/bing-background') return { url: '' } as never
      if (url === '/auth/me') throw { response: { status: 401, data: { detail: 'token invalid' } } }
      return {} as never
    })
    vi.spyOn(apiClient, 'post').mockResolvedValue({ access_token: 'temp-bad-token' } as never)
    renderLogin('/login')

    fireEvent.change(screen.getByLabelText(zhCommon.username), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(zhCommon.password), { target: { value: 'bad' } })
    fireEvent.click(screen.getByRole('button', { name: zhAuth.signInButton }))

    await waitFor(() => {
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
    })
    expect(screen.queryByTestId('home-landing')).not.toBeInTheDocument()
    expect(useAuthStore.getState().token).toBe('')
    expect(localStorage.getItem('token')).toBeNull()
  })
})
