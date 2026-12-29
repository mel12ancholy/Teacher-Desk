import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InternalAxiosRequestConfig } from 'axios'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { toast } from '@teacher-desk/ui'
import { changeAppLocale, i18n } from '@teacher-desk/i18n'
import { renderWithProviders } from '../../../../tests/frontend/setup'
import { apiClient } from './apiClient'
import ParentLayout, { clearParentSession, PARENT_AUTH_STORAGE_KEYS } from './ParentLayout'
import { ParentGuard, parentRouteLoaders } from './router'

describe('parent shell: apiClient, guard, ParentLayout', () => {
  beforeEach(async () => {
    localStorage.clear()
    await changeAppLocale('zh-CN')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('parent apiClient has /api baseURL, no JWT header, unwraps data, rejects Error with detail message and never toasts', async () => {
    expect(apiClient.instance.defaults.baseURL).toBe('/api')
    expect(apiClient.instance.defaults.timeout).toBe(10000)

    const toastSpy = vi.spyOn(toast, 'error')
    let sawAuthHeader: unknown

    const okData = await apiClient.get(
      '/parent/verify/ABCD1234',
      {
        adapter: async (config: InternalAxiosRequestConfig) => {
          sawAuthHeader = config.headers?.get?.('Authorization') ?? config.headers?.Authorization
          return {
            data: { valid: true, student_name: 'Xiao' },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          }
        },
      } as never,
    )
    expect(okData).toEqual({ valid: true, student_name: 'Xiao' })
    expect(sawAuthHeader).toBeUndefined()

    let caught: unknown
    try {
      await apiClient.get('/parent/scores/BADCODE', {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw {
            message: 'Request failed with status code 400',
            config,
            response: {
              data: { detail: '家长码不存在' },
              status: 400,
              statusText: 'Bad Request',
              headers: {},
              config,
            },
          }
        },
      } as never)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toBe('家长码不存在')
    expect((caught as unknown as { detail: string }).detail).toBe('家长码不存在')

    // Network failure: message falls back to localized networkError string, never raw stack/axios text.
    let netErr: unknown
    try {
      await apiClient.get('/parent/stats/ABCD1234', {
        adapter: async (config: InternalAxiosRequestConfig) => {
          throw { message: 'Network Error', config }
        },
      } as never)
    } catch (err) {
      netErr = err
    }
    expect(netErr).toBeInstanceOf(Error)
    expect((netErr as Error).message).toBe(i18n.t('common:networkError'))
    expect((netErr as Error).message).not.toBe('Network Error')

    expect(toastSpy).not.toHaveBeenCalled()
  })

  it('clearParentSession removes the 5 legacy parent keys and keeps app_locale', () => {
    for (const key of PARENT_AUTH_STORAGE_KEYS) {
      localStorage.setItem(key, 'value')
    }
    localStorage.setItem('app_locale', 'en-US')
    clearParentSession()
    for (const key of PARENT_AUTH_STORAGE_KEYS) {
      expect(localStorage.getItem(key)).toBeNull()
    }
    expect(localStorage.getItem('app_locale')).toBe('en-US')
  })

  it('parentRouteLoaders contains the 5 parent page loader functions', () => {
    expect(Object.keys(parentRouteLoaders).sort()).toEqual([
      '/home',
      '/homework',
      '/login',
      '/notifications',
      '/scores',
    ])
  })

  it('ParentGuard redirects to /login without parent_code and passes with parent_code', async () => {
    renderWithProviders(
      <Routes>
        <Route
          path="/scores"
          element={
            <ParentGuard>
              <div data-testid="secret-parent">secret</div>
            </ParentGuard>
          }
        />
        <Route path="/login" element={<div data-testid="parent-login">login</div>} />
      </Routes>,
      { route: '/scores', locale: 'zh-CN' },
    )
    expect(await screen.findByTestId('parent-login')).toBeInTheDocument()
    expect(screen.queryByTestId('secret-parent')).toBeNull()

    localStorage.setItem('parent_code', 'ABCD1234')
    renderWithProviders(
      <Routes>
        <Route
          path="/scores"
          element={
            <ParentGuard>
              <div data-testid="secret-parent-ok">secret ok</div>
            </ParentGuard>
          }
        />
      </Routes>,
      { route: '/scores', locale: 'zh-CN' },
    )
    expect(await screen.findByTestId('secret-parent-ok')).toBeInTheDocument()
  })

  it('ParentLayout shows student info, 4 nav links, language switcher and exit action', async () => {
    localStorage.setItem('parent_code', 'ABCD1234')
    localStorage.setItem('student_name', '小明')
    localStorage.setItem('class_name', '七年级3班')

    const user = userEvent.setup()
    renderWithProviders(
      <Routes>
        <Route path="/" element={<ParentLayout />}>
          <Route path="home" element={<div data-testid="parent-home-content">home content</div>} />
        </Route>
        <Route path="/login" element={<div data-testid="parent-login-page">login page</div>} />
      </Routes>,
      { route: '/home', locale: 'zh-CN' },
    )

    expect(screen.getByText('家长端口')).toBeInTheDocument()
    expect(screen.getByText('小明')).toBeInTheDocument()
    expect(screen.getByText('七年级3班')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('href', '/home')
    expect(screen.getByRole('link', { name: '成绩查询' })).toHaveAttribute('href', '/scores')
    expect(screen.getByRole('link', { name: '班级作业' })).toHaveAttribute('href', '/homework')
    expect(screen.getByRole('link', { name: '班级通知' })).toHaveAttribute('href', '/notifications')
    expect(screen.getByTestId('parent-home-content')).toBeInTheDocument()

    const langSelect = screen.getByRole('combobox', { name: '切换语言' })
    await user.selectOptions(langSelect, 'en-US')
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Home' })).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: 'Scores' })).toBeInTheDocument()
    expect(screen.getByText('Parent Portal')).toBeInTheDocument()

    await user.selectOptions(langSelect, 'zh-CN')
    await waitFor(() => {
      expect(screen.getByRole('link', { name: '首页' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /退出绑定/ }))
    expect(await screen.findByTestId('parent-login-page')).toBeInTheDocument()
    expect(localStorage.getItem('parent_code')).toBeNull()
    expect(localStorage.getItem('student_name')).toBeNull()
  })
})
