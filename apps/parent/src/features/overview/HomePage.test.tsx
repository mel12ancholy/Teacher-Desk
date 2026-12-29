import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { changeAppLocale } from '@teacher-desk/i18n'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import HomePage from './HomePage'
import { getScores, getStats, getStudent } from './api'
import type { ParentStatsResponse } from '../../shared/types'

vi.mock('./api', () => ({
  getStudent: vi.fn(),
  getStats: vi.fn(),
  getScores: vi.fn(),
}))

const mockGetStudent = vi.mocked(getStudent)
const mockGetStats = vi.mocked(getStats)
const mockGetScores = vi.mocked(getScores)

const studentInfo = {
  student_id: 42,
  student_name: '小明',
  student_no: '20260101',
  class_id: 7,
  class_name: '七年级3班',
  gender: 'male',
  parent_code: 'ABCD1234',
}

const baseStats: ParentStatsResponse = {
  student_name: '小明',
  class_name: '七年级3班',
  semester: '全部',
  total_exams: 4,
  average_score: 85.25,
  total_attendance_days: 40,
  attendance_rate: 95,
}

function seedSession() {
  localStorage.setItem('parent_code', 'ABCD1234')
  localStorage.setItem('student_name', '小明')
  localStorage.setItem('class_name', '七年级3班')
  localStorage.setItem('student_id', '42')
  localStorage.setItem('class_id', '7')
}

describe('HomePage', () => {
  beforeEach(async () => {
    localStorage.clear()
    seedSession()
    await changeAppLocale('zh-CN')
    vi.clearAllMocks()
    mockGetStudent.mockResolvedValue(studentInfo)
    mockGetStats.mockResolvedValue(baseStats)
    mockGetScores.mockResolvedValue({
      total: 1,
      student_name: '小明',
      scores: [
        {
          id: 11,
          subject_name: '数学',
          score: 85,
          exam_type: 'midterm',
          exam_date: '2025-11-10',
          semester: '2025-2',
        },
      ],
    })
  })

  afterEach(async () => {
    cleanup()
    await changeAppLocale('zh-CN')
    localStorage.clear()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('renders child info card, backend raw stats overview and quick menu links', async () => {
    renderWithProviders(<HomePage />, { route: '/home', locale: 'zh-CN' })

    expect(await screen.findByText('孩子信息')).toBeInTheDocument()
    expect(screen.getByText('学号：20260101')).toBeInTheDocument()
    expect(screen.getByText('平均成绩')).toBeInTheDocument()
    expect(await screen.findByText('85.25')).toBeInTheDocument()
    expect(screen.getByText('出勤率')).toBeInTheDocument()
    expect(screen.getByText('95')).toBeInTheDocument()
    expect(screen.getByText('成绩记录')).toBeInTheDocument()
    expect(screen.queryByText('考试次数')).toBeNull()
    expect(screen.queryByText('优秀率')).toBeNull()
    expect(screen.queryByText('及格率')).toBeNull()

    expect(mockGetStudent).toHaveBeenCalledWith('ABCD1234')
    expect(mockGetStats).toHaveBeenCalledWith('ABCD1234')
    expect(mockGetScores).toHaveBeenCalledWith('ABCD1234', { page: 1, page_size: 5 })

    expect(screen.getByRole('link', { name: '成绩查询' })).toHaveAttribute('href', '/scores')
    expect(screen.getByRole('link', { name: '班级通知' })).toHaveAttribute('href', '/notifications')
    expect(screen.getByRole('link', { name: '班级作业' })).toHaveAttribute('href', '/homework')
    expect(screen.getByRole('link', { name: /查看全部/ })).toHaveAttribute('href', '/scores')
  })

  it('renders recent scores raw values with exam type and score badge', async () => {
    renderWithProviders(<HomePage />, { route: '/home', locale: 'zh-CN' })

    const recent = await screen.findByTestId('recent-scores-list')
    await within(recent).findByText('数学')
    expect(within(recent).getByText('期中')).toBeInTheDocument()
    expect(within(recent).getByText('85')).toBeInTheDocument()
  })

  it('shows localized Empty for empty recent scores', async () => {
    mockGetScores.mockResolvedValueOnce({ total: 0, student_name: '小明', scores: [] })
    renderWithProviders(<HomePage />, { route: '/home', locale: 'zh-CN' })
    expect(await screen.findByText('暂无成绩记录')).toBeInTheDocument()
  })

  it('handles zero-score and zero-exam boundaries without NaN or Infinity', async () => {
    mockGetStats.mockResolvedValueOnce({
      ...baseStats,
      total_exams: 0,
      average_score: 0,
      total_attendance_days: 0,
      attendance_rate: 100,
    })
    const { unmount } = renderWithProviders(<HomePage />, { route: '/home', locale: 'zh-CN' })
    await screen.findByText('孩子信息')
    await waitFor(() => expect(mockGetStats).toHaveBeenCalled())
    expect(document.body.textContent).not.toContain('NaN')
    expect(document.body.textContent).not.toContain('Infinity')
    unmount()

    mockGetStats.mockResolvedValueOnce({ ...baseStats, total_exams: 2, average_score: 0, attendance_rate: 88 })
    renderWithProviders(<HomePage />, { route: '/home', locale: 'zh-CN' })
    // Real 0 average with existing exams is shown as 0, never NaN or scaled.
    expect(await screen.findByText('0')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('NaN')
  })

  it('shows inline error feedback with retry when stats request fails and recovers', async () => {
    mockGetStats
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(baseStats)
    const user = userEvent.setup()
    renderWithProviders(<HomePage />, { route: '/home', locale: 'zh-CN' })

    const alerts = await screen.findAllByRole('alert')
    expect(alerts.length).toBeGreaterThan(0)
    expect(alerts[0].textContent?.trim().length).toBeGreaterThan(0)

    const retryButtons = screen.getAllByRole('button', { name: '重试' })
    await user.click(retryButtons[0])
    expect(await screen.findByText('85.25')).toBeInTheDocument()
    expect(mockGetStats.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('labels total_exams overview card as Score records in English', async () => {
    renderWithProviders(<HomePage />, { route: '/home', locale: 'en-US' })
    expect(await screen.findByText('Score records')).toBeInTheDocument()
    expect(screen.queryByText('Exam count')).toBeNull()
  })
})
