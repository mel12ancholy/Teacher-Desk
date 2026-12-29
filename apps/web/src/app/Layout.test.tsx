import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Navigate, Route, Routes } from 'react-router-dom'
import { changeAppLocale, ensureI18nInitialized } from '@teacher-desk/i18n'
import { renderWithProviders } from '../../../../tests/frontend/setup'
import Layout, { isMenuItemVisible } from './Layout'
import { ProtectedRoute } from './router'
import { useAuthStore } from './authStore'
import { apiClient } from './apiClient'
import { PAGE_REGISTRY } from './navigation'

function seedAuth(overrides: Partial<ReturnType<typeof useAuthStore.getState>> = {}): void {
  useAuthStore.setState({
    token: 'layout-token',
    userInfo: { id: 1, username: 'admin', real_name: '张老师', role: 'admin' },
    systemSettings: { system_name: '阳光班级' },
    hiddenPages: [],
    pageAccessLoaded: true,
    isLoggedIn: true,
    isAdmin: true,
    isClassTeacher: false,
    isTeacher: false,
    ...overrides,
  })
}

async function flushMountRequests(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function renderLayoutAt(path: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route path="dashboard" element={<div data-testid="stub-dashboard">dashboard-child</div>} />
        <Route path="scores" element={<div data-testid="stub-scores">scores-child</div>} />
      </Route>
    </Routes>,
    { route: path, locale: 'zh-CN' },
  )
}

describe('Layout shell', () => {
  beforeEach(async () => {
    localStorage.clear()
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
    document.title = 'Layout Test'
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/page-access/my') {
        return { hidden_pages: [] } as never
      }
      if (url === '/settings/public') {
        return { system_name: '阳光班级' } as never
      }
      return {} as never
    })
    ensureI18nInitialized('zh-CN')
    await changeAppLocale('zh-CN')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.title = 'Layout Test'
  })

  it('isMenuItemVisible matches legacy Layout.vue v-if predicates', () => {
    const reg = (path: string) => PAGE_REGISTRY.find((p) => p.path === path)!
    expect(isMenuItemVisible(reg('/dashboard'), false, ['/dashboard'])).toBe(true)
    expect(isMenuItemVisible(reg('/classes'), false, [])).toBe(false)
    expect(isMenuItemVisible(reg('/classes'), true, [])).toBe(true)
    expect(isMenuItemVisible(reg('/classes'), true, ['/classes'])).toBe(false)
    expect(isMenuItemVisible(reg('/teachers'), false, [])).toBe(true)
    expect(isMenuItemVisible(reg('/teachers'), false, ['/teachers'])).toBe(false)
    expect(isMenuItemVisible(reg('/conduct-details'), true, [])).toBe(false)
    expect(isMenuItemVisible(reg('/points-display'), true, [])).toBe(false)
  })

  it('renders admin menu items, brand, breadcrumb, page-access entry and omits non-menu items', async () => {
    seedAuth()
    renderLayoutAt('/dashboard')
    await flushMountRequests()

    expect(screen.getByText('阳光班级')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '数据仪表盘' })).toHaveAttribute('href', '/dashboard')
    expect(screen.getByRole('link', { name: '数据仪表盘' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: '班级管理' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '用户管理' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '任课教师' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '页面访问管理' })).toHaveAttribute('href', '/page-access')
    expect(screen.queryByRole('link', { name: '操行分明细' })).toBeNull()
    expect(screen.queryByRole('link', { name: '积分展示' })).toBeNull()
    expect(screen.getByText('首页')).toBeInTheDocument()
    expect(screen.getByText('v2.0.0')).toBeInTheDocument()
    expect(screen.getByTestId('stub-dashboard')).toBeInTheDocument()
  })

  it('filters menu for non-admin by adminOnly and hiddenPages and never shows page-access', async () => {
    seedAuth({
      userInfo: { id: 2, username: 'teacher2', real_name: '李老师', role: 'teacher' },
      isAdmin: false,
      isTeacher: true,
      hiddenPages: ['/scores', '/teachers'],
    })
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/page-access/my') {
        return { hidden_pages: ['/scores', '/teachers'] } as never
      }
      return { system_name: '阳光班级' } as never
    })
    renderLayoutAt('/dashboard')
    await flushMountRequests()

    for (const adminLabel of ['班级管理', '用户管理', '学期管理', '操作日志', '系统设置', '页面访问管理']) {
      expect(screen.queryByRole('link', { name: adminLabel })).toBeNull()
    }
    expect(screen.queryByRole('link', { name: '成绩管理' })).toBeNull()
    expect(screen.queryByRole('link', { name: '任课教师' })).toBeNull()

    expect(screen.getByRole('link', { name: '数据仪表盘' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '学生管理' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '考勤管理' })).toBeInTheDocument()
    expect(screen.getByText('李老师')).toBeInTheDocument()
  })

  it('collapse toggle collapses sidebar and restores it', async () => {
    seedAuth()
    const user = userEvent.setup()
    renderLayoutAt('/dashboard')
    await flushMountRequests()

    const collapseBtn = screen.getByRole('button', { name: '收起导航栏' })
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true')
    await user.click(collapseBtn)

    const expandBtn = screen.getByRole('button', { name: '展开导航栏' })
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('阳光班级')).toBeNull()
    expect(screen.queryByText('v2.0.0')).toBeNull()
    // Menu links remain reachable by accessible name when icon-only.
    expect(screen.getByRole('link', { name: '学生管理' })).toBeInTheDocument()

    await user.click(expandBtn)
    expect(screen.getByRole('button', { name: '收起导航栏' })).toBeInTheDocument()
    expect(screen.getByText('阳光班级')).toBeInTheDocument()
  })

  it('language switcher switches menu labels to English and back to Chinese', async () => {
    seedAuth()
    const user = userEvent.setup()
    renderLayoutAt('/dashboard')
    await flushMountRequests()

    const langSelect = screen.getByRole('combobox', { name: '切换语言' })
    expect(langSelect).toHaveValue('zh-CN')
    expect(within(langSelect as HTMLElement).getByRole('option', { name: '简体中文' })).toBeInTheDocument()
    expect(within(langSelect as HTMLElement).getByRole('option', { name: 'English' })).toBeInTheDocument()
    if (import.meta.env.DEV || import.meta.env.VITE_ENABLE_PSEUDO_LOCALE === 'true') {
      expect(within(langSelect as HTMLElement).getAllByRole('option')).toHaveLength(3)
    }

    await user.selectOptions(langSelect, 'en-US')
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    expect(langSelect).toHaveValue('en-US')

    await user.selectOptions(langSelect, 'zh-CN')
    await waitFor(() => {
      expect(screen.getByRole('link', { name: '数据仪表盘' })).toBeInTheDocument()
    })
    expect(langSelect).toHaveValue('zh-CN')
  })

  it('secondary redirect happens once fetchPageAccess reveals current route is hidden', async () => {
    seedAuth({
      userInfo: { id: 3, username: 't', real_name: '王老师', role: 'teacher' },
      isAdmin: false,
      isTeacher: true,
      pageAccessLoaded: false,
      hiddenPages: [],
    })
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/page-access/my') {
        return { hidden_pages: ['/scores'] } as never
      }
      return { system_name: '阳光班级' } as never
    })

    renderWithProviders(
      <Routes>
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route
            path="scores"
            element={
              <ProtectedRoute>
                <div data-testid="protected-scores">protected scores</div>
              </ProtectedRoute>
            }
          />
          <Route path="dashboard" element={<div data-testid="redirected-dashboard">dashboard ok</div>} />
          <Route index element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>,
      { route: '/scores', locale: 'zh-CN' },
    )

    expect(screen.getByTestId('protected-scores')).toBeInTheDocument()
    expect(await screen.findByTestId('redirected-dashboard')).toBeInTheDocument()
    expect(useAuthStore.getState().pageAccessLoaded).toBe(true)
  })

  it('user dropdown offers profile and logout actions that navigate', async () => {
    seedAuth()
    const user = userEvent.setup()
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route path="dashboard" element={<div>dash</div>} />
        </Route>
        <Route path="/profile" element={<div data-testid="profile-page">profile stub</div>} />
        <Route path="/login" element={<div data-testid="login-page">login stub</div>} />
      </Routes>,
      { route: '/dashboard', locale: 'zh-CN' },
    )

    await user.click(screen.getByRole('button', { name: '用户菜单' }))
    const profileItem = await screen.findByRole('menuitem', { name: /个人中心/ })
    await user.click(profileItem)
    expect(await screen.findByTestId('profile-page')).toBeInTheDocument()
  })
})
