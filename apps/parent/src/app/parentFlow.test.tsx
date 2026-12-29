import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { I18nextProvider } from 'react-i18next'
import { changeAppLocale, ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import App from './App'
import { apiClient } from './apiClient'
import { parentAccessDecision } from './guards'

function mockApiRoutes(handler: (url: string) => unknown) {
  return vi.spyOn(apiClient, 'get').mockImplementation(
    (async (url: string) => handler(url)) as unknown as typeof apiClient.get,
  )
}

function renderParentApp(initialEntry: string, basename?: string, locale = 'zh-CN') {
  ensureI18nInitialized(locale)
  if (i18n.language !== locale) {
    void i18n.changeLanguage(locale)
  }
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={[initialEntry]} basename={basename}>
          {children}
        </MemoryRouter>
      </I18nextProvider>
    )
  }
  return render(<App />, { wrapper: Wrapper })
}

function defaultParentApiHandler(url: string): unknown {
  if (url.startsWith('/parent/verify/')) {
    return { valid: true, message: '验证成功', student_name: '小明', class_name: '七年级3班' }
  }
  if (url.startsWith('/parent/student/')) {
    return {
      student_id: 42,
      student_name: '小明',
      student_no: '20260101',
      class_id: 7,
      class_name: '七年级3班',
      gender: 'male',
      parent_code: 'ABCD1234',
    }
  }
  if (url.startsWith('/parent/stats/')) {
    return {
      student_name: '小明',
      class_name: '七年级3班',
      semester: '全部',
      total_exams: 2,
      average_score: 86.5,
      total_attendance_days: 30,
      attendance_rate: 100,
    }
  }
  if (url.startsWith('/parent/scores/')) {
    return {
      total: 1,
      student_name: '小明',
      scores: [
        {
          id: 1,
          subject_name: '数学',
          score: 85,
          exam_type: 'midterm',
          exam_date: '2025-11-10',
          semester: '2025-2',
        },
      ],
    }
  }
  return { total: 0 }
}

describe('parent app routing, guard, full login/logout flow and basename', () => {
  beforeEach(async () => {
    localStorage.clear()
    await changeAppLocale('zh-CN')
  })

  afterEach(async () => {
    cleanup()
    await changeAppLocale('zh-CN')
    localStorage.clear()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('pure parentAccessDecision protects legacy 4 routes and leaves /login and / public', () => {
    for (const path of ['/home', '/scores', '/homework', '/notifications']) {
      expect(parentAccessDecision(path, false)).toBe('/login')
      expect(parentAccessDecision(path, true)).toBeNull()
    }
    expect(parentAccessDecision('/login', false)).toBeNull()
    expect(parentAccessDecision('/login', true)).toBeNull()
    expect(parentAccessDecision('/', false)).toBeNull()
  })

  it('unauthenticated visit to /scores in full App redirects to /login and shows login form only', async () => {
    const spy = mockApiRoutes(defaultParentApiHandler)
    renderParentApp('/scores')

    expect(await screen.findByRole('heading', { name: '家长端口' })).toBeInTheDocument()
    expect(screen.getByLabelText('家长码')).toBeInTheDocument()
    expect(screen.queryByTestId('scores-list')).toBeNull()
    expect(screen.queryByText('成绩查询')).toBeNull()
    expect(spy).not.toHaveBeenCalledWith(expect.stringContaining('/parent/scores/'), expect.anything())
  })

  it('root path / without code redirects to /login per legacy router', async () => {
    renderParentApp('/')
    expect(await screen.findByRole('heading', { name: '家长端口' })).toBeInTheDocument()
    expect(screen.getByLabelText('家长码')).toBeInTheDocument()
  })

  it('full valid login navigates to lazy HomePage and ParentLayout exit clears session but keeps app_locale', async () => {
    localStorage.setItem('app_locale', 'zh-CN')
    const spy = mockApiRoutes(defaultParentApiHandler)
    const user = userEvent.setup()
    renderParentApp('/login')

    await user.type(screen.getByLabelText('家长码'), 'ABCD1234')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    // Lazy HomePage child card heading proves navigation into protected shell succeeded.
    expect(await screen.findByText('孩子信息')).toBeInTheDocument()
    expect(await screen.findByText('平均成绩')).toBeInTheDocument()
    expect(localStorage.getItem('parent_code')).toBe('ABCD1234')
    expect(localStorage.getItem('student_id')).toBe('42')
    expect(localStorage.getItem('class_id')).toBe('7')

    await user.click(screen.getByRole('button', { name: /退出绑定/ }))
    expect(await screen.findByRole('heading', { name: '家长端口' })).toBeInTheDocument()
    expect(screen.getByLabelText('家长码')).toBeInTheDocument()
    for (const key of ['parent_code', 'student_name', 'class_name', 'student_id', 'class_id']) {
      expect(localStorage.getItem(key)).toBeNull()
    }
    expect(localStorage.getItem('app_locale')).toBe('zh-CN')
    expect(spy).toHaveBeenCalledWith('/parent/verify/ABCD1234')
  })

  it('under basename /parent/ all Link hrefs stay inside /parent/ prefix', async () => {
    localStorage.setItem('parent_code', 'ABCD1234')
    localStorage.setItem('student_name', '小明')
    localStorage.setItem('class_name', '七年级3班')
    mockApiRoutes(defaultParentApiHandler)

    renderParentApp('/parent/scores', '/parent/')

    expect(await screen.findByText('85')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '返回首页' })).toBeInTheDocument()

    const links = screen.getAllByRole('link')
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      const href = link.getAttribute('href') ?? ''
      expect(href.startsWith('/parent/')).toBe(true)
      expect(href).not.toContain('/parent/parent/')
    }

    expect(screen.getAllByRole('link', { name: '首页' })[0]).toHaveAttribute('href', '/parent/home')
    expect(screen.getAllByRole('link', { name: '成绩查询' })[0]).toHaveAttribute('href', '/parent/scores')
  })

  it('under basename /parent/ unauthenticated protected deep link redirects to /parent/login', async () => {
    renderParentApp('/parent/scores', '/parent/')

    expect(await screen.findByRole('heading', { name: '家长端口' })).toBeInTheDocument()
    expect(screen.getByLabelText('家长码')).toBeInTheDocument()
    expect(screen.queryByTestId('scores-list')).toBeNull()
    expect(within(document.body).queryByText('考试次数')).toBeNull()
  })
})
