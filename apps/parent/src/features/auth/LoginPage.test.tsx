import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { changeAppLocale, i18n } from '@teacher-desk/i18n'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import LoginPage from './LoginPage'
import { getStudent, verifyCode } from './api'

vi.mock('./api', () => ({
  verifyCode: vi.fn(),
  getStudent: vi.fn(),
}))

const mockVerifyCode = vi.mocked(verifyCode)
const mockGetStudent = vi.mocked(getStudent)

const SESSION_KEYS = [
  'parent_code',
  'student_name',
  'class_name',
  'student_id',
  'class_id',
] as const

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-display">{location.pathname}</div>
}

function renderLogin(route = '/login') {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/home" element={<div data-testid="home-page-marker">home</div>} />
      </Routes>
      <LocationProbe />
    </>,
    { route, locale: 'zh-CN' },
  )
}

describe('LoginPage', () => {
  beforeEach(async () => {
    localStorage.clear()
    await changeAppLocale('zh-CN')
    vi.clearAllMocks()
  })

  afterEach(async () => {
    cleanup()
    await changeAppLocale('zh-CN')
    localStorage.clear()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('renders portal heading, labeled 8-char code input, bind button, tips and language switcher', () => {
    renderLogin()
    expect(screen.getByRole('heading', { name: '家长端口' })).toBeInTheDocument()
    const input = screen.getByLabelText('家长码') as HTMLInputElement
    expect(input).toHaveAttribute('maxlength', '8')
    expect(input).toHaveAttribute('placeholder', '请输入8位家长码')
    expect(screen.getByRole('button', { name: '绑定孩子' })).toBeInTheDocument()
    expect(screen.getByText('请使用班主任提供的8位家长码')).toBeInTheDocument()
    expect(screen.getByText('如有疑问请联系学校老师')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '切换语言' })).toBeInTheDocument()
  })

  it('blocks submit for 7-char code before calling verifyCode', async () => {
    const user = userEvent.setup()
    renderLogin()
    await user.type(screen.getByLabelText('家长码'), '1234567')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/8/)
    expect(mockVerifyCode).not.toHaveBeenCalled()
    expect(localStorage.getItem('parent_code')).toBeNull()
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')
  })

  it('shows localized invalid message and does not write session or navigate when valid=false', async () => {
    mockVerifyCode.mockResolvedValueOnce({ valid: false, message: '家长码无效' })
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('家长码'), 'ABCD1234')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/家长码无效/)
    await waitFor(() => expect(screen.getByRole('button', { name: '绑定孩子' })).toBeEnabled())
    expect(localStorage.getItem('parent_code')).toBeNull()
    expect(mockGetStudent).not.toHaveBeenCalled()
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')
    expect(screen.getByRole('heading', { name: '家长端口' })).toBeInTheDocument()
  })

  it('distinguishes expired code message when verify returns valid=false with expired reason', async () => {
    mockVerifyCode.mockResolvedValueOnce({ valid: false, message: '家长码已过期' })
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('家长码'), 'ABCD1234')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/家长码已过期/)
    expect(localStorage.getItem('parent_code')).toBeNull()
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')
  })

  it('shows localized network error on network rejection and stays on login', async () => {
    mockVerifyCode.mockRejectedValueOnce(new Error('Network down'))
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('家长码'), 'ABCD1234')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent?.trim().length).toBeGreaterThan(0)
    expect(alert).toHaveTextContent(i18n.t('common:networkError'))
    expect(alert).not.toHaveTextContent(/家长码无效，请核对/)
    expect(localStorage.getItem('parent_code')).toBeNull()
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')
  })

  it('shows localized rate-limit feedback on 429 HTTP error without navigating', async () => {
    const rateErr = Object.assign(new Error('rate limited'), { status: 429, detail: 'rate limited' })
    mockVerifyCode.mockRejectedValueOnce(rateErr)
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('家长码'), 'ABCD1234')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/频繁|稍后再试/)
    expect(localStorage.getItem('parent_code')).toBeNull()
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')
  })

  it('writes all 5 legacy session keys on valid verify + student fetch and navigates to /home', async () => {
    localStorage.setItem('app_locale', 'zh-CN')
    mockVerifyCode.mockResolvedValueOnce({
      valid: true,
      message: '验证成功',
      student_name: '小明',
      class_name: '七年级3班',
    })
    mockGetStudent.mockResolvedValueOnce({
      student_id: 42,
      student_name: '小明',
      student_no: 'S001',
      class_id: 7,
      class_name: '七年级3班',
      gender: 'male',
      parent_code: 'ABCD1234',
    })
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('家长码'), 'abcd1234')
    await user.keyboard('{Enter}')

    expect(await screen.findByTestId('home-page-marker')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent('/home')
    })
    expect(mockVerifyCode).toHaveBeenCalledWith('ABCD1234')
    expect(mockGetStudent).toHaveBeenCalledWith('ABCD1234')
    expect(localStorage.getItem('parent_code')).toBe('ABCD1234')
    expect(localStorage.getItem('student_name')).toBe('小明')
    expect(localStorage.getItem('class_name')).toBe('七年级3班')
    expect(localStorage.getItem('student_id')).toBe('42')
    expect(localStorage.getItem('class_id')).toBe('7')
    expect(localStorage.getItem('app_locale')).toBe('zh-CN')
  })

  it('shows error, writes zero session keys and stays on login if student detail fetch fails after verify', async () => {
    mockVerifyCode.mockResolvedValueOnce({
      valid: true,
      message: '验证成功',
      student_name: '小明',
      class_name: '七年级3班',
    })
    mockGetStudent.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403, detail: '家长码已过期' }))
    const user = userEvent.setup()
    renderLogin()

    await user.type(screen.getByLabelText('家长码'), 'ABCD1234')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: '绑定孩子' })).toBeEnabled())
    for (const key of SESSION_KEYS) {
      expect(localStorage.getItem(key)).toBeNull()
    }
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')
  })

  it('does not partially overwrite an existing session when getStudent rejects with network error or 429', async () => {
    const previousSession: Record<string, string> = {
      parent_code: 'OLD12345',
      student_name: '旧学生',
      class_name: '旧班级',
      student_id: '11',
      class_id: '22',
    }
    for (const [key, value] of Object.entries(previousSession)) {
      localStorage.setItem(key, value)
    }

    const user = userEvent.setup()
    renderLogin()

    // Attempt 1: verify succeeds but getStudent fails with network rejection (no status).
    mockVerifyCode.mockResolvedValueOnce({
      valid: true,
      message: '验证成功',
      student_name: '新学生',
      class_name: '新班级',
    })
    mockGetStudent.mockRejectedValueOnce(new Error('Network down'))

    await user.type(screen.getByLabelText('家长码'), 'NEW12345')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    const networkAlert = await screen.findByRole('alert')
    expect(networkAlert).toHaveTextContent(String(i18n.t('common:networkError')))
    await waitFor(() => expect(screen.getByRole('button', { name: '绑定孩子' })).toBeEnabled())
    for (const key of SESSION_KEYS) {
      expect(localStorage.getItem(key)).toBe(previousSession[key])
    }
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')

    // Attempt 2: verify succeeds but getStudent fails with 429 rate-limit rejection.
    mockVerifyCode.mockResolvedValueOnce({
      valid: true,
      message: '验证成功',
      student_name: '新学生',
      class_name: '新班级',
    })
    mockGetStudent.mockRejectedValueOnce(Object.assign(new Error('rate limited'), { status: 429 }))

    const input = screen.getByLabelText('家长码')
    await user.clear(input)
    await user.type(input, 'RATE4299')
    await user.click(screen.getByRole('button', { name: '绑定孩子' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('操作过于频繁，请稍后再试')
    })
    await waitFor(() => expect(screen.getByRole('button', { name: '绑定孩子' })).toBeEnabled())
    for (const key of SESSION_KEYS) {
      expect(localStorage.getItem(key)).toBe(previousSession[key])
    }
    expect(screen.getByTestId('location-display')).toHaveTextContent('/login')
  })

  it('language switcher on login switches heading and labels to English and stores app_locale', async () => {
    const user = userEvent.setup()
    renderLogin()

    await user.selectOptions(screen.getByRole('combobox', { name: '切换语言' }), 'en-US')
    expect(await screen.findByRole('heading', { name: 'Parent Portal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Link child' })).toBeInTheDocument()
    expect(localStorage.getItem('app_locale')).toBe('en-US')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Switch language' }), 'zh-CN')
    expect(await screen.findByRole('heading', { name: '家长端口' })).toBeInTheDocument()
    expect(localStorage.getItem('app_locale')).toBe('zh-CN')
  })
})
