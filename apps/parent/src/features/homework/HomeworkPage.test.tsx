import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { changeAppLocale } from '@teacher-desk/i18n'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import HomeworkPage from './HomeworkPage'
import { getHomework } from './api'
import type { ParentHomeworkItem } from '../../shared/types'

vi.mock('./api', () => ({
  getHomework: vi.fn(),
}))

const mockGetHomework = vi.mocked(getHomework)

const pastDue = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
const futureDue = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString()

const overdueItem: ParentHomeworkItem = {
  id: 1,
  title: '数学练习册',
  content: '完成第10页全部应用题',
  subject_name: '数学',
  due_date: pastDue,
  created_at: pastDue,
  creator_name: '王老师',
}

const activeItem: ParentHomeworkItem = {
  id: 2,
  title: '语文朗读',
  content: null,
  subject_name: '语文',
  due_date: futureDue,
  created_at: futureDue,
  creator_name: '李老师',
}

function renderHomework(locale = 'zh-CN') {
  return renderWithProviders(
    <Routes>
      <Route path="/homework" element={<HomeworkPage />} />
      <Route path="/home" element={<div data-testid="home-target">home</div>} />
    </Routes>,
    { route: '/homework', locale },
  )
}

describe('HomeworkPage', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('parent_code', 'ABCD1234')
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

  it('renders homework list with overdue/in-progress badges, subject, creator and count', async () => {
    mockGetHomework.mockResolvedValueOnce({ total: 2, homeworks: [overdueItem, activeItem] })
    renderHomework()

    expect(await screen.findByText('数学练习册')).toBeInTheDocument()
    expect(screen.getByText('语文朗读')).toBeInTheDocument()
    expect(screen.getByText('已截止')).toBeInTheDocument()
    expect(screen.getByText('进行中')).toBeInTheDocument()
    expect(screen.getByText('数学')).toBeInTheDocument()
    expect(screen.getByText('共 2 条')).toBeInTheDocument()
    expect(screen.getByText(/王老师/)).toBeInTheDocument()
    expect(mockGetHomework).toHaveBeenCalledWith('ABCD1234', { page: 1, page_size: 10 })
  })

  it('opens detail drawer on card click with content and closes cleanly', async () => {
    mockGetHomework.mockResolvedValueOnce({ total: 1, homeworks: [overdueItem] })
    const user = userEvent.setup()
    renderHomework()
    await screen.findByText('数学练习册')

    await user.click(screen.getByText('数学练习册'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('完成第10页全部应用题')).toBeInTheDocument()
    expect(within(dialog).getByText(/作业内容/)).toBeInTheDocument()
    expect(within(dialog).getByText(/王老师/)).toBeInTheDocument()
    expect(within(dialog).getByText('已截止')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows localized no-content fallback in drawer when content is null', async () => {
    mockGetHomework.mockResolvedValueOnce({ total: 1, homeworks: [activeItem] })
    const user = userEvent.setup()
    renderHomework()
    await screen.findByText('语文朗读')

    await user.click(screen.getByRole('button', { name: /查看详情/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('暂无内容')).toBeInTheDocument()
    expect(within(dialog).getByText('进行中')).toBeInTheDocument()
  })

  it('renders localized Empty state for empty homework', async () => {
    mockGetHomework.mockResolvedValue({ total: 0, homeworks: [] })
    const { unmount } = renderHomework('zh-CN')
    expect(await screen.findByText('暂无作业')).toBeInTheDocument()
    unmount()

    renderHomework('en-US')
    expect(await screen.findByText('No homework')).toBeInTheDocument()
  })

  it('shows network error alert and recovers after retry', async () => {
    mockGetHomework
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({ total: 1, homeworks: [activeItem] })
    const user = userEvent.setup()
    renderHomework()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('作业加载失败，请检查网络后重试')
    expect(screen.queryByText('暂无作业')).toBeNull()

    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('语文朗读')).toBeInTheDocument()
    expect(mockGetHomework).toHaveBeenCalledTimes(2)
  })

  it('requests page 2 with page_size 10 on pagination next click', async () => {
    mockGetHomework.mockResolvedValue({ total: 25, homeworks: [activeItem] })
    const user = userEvent.setup()
    renderHomework()
    await screen.findByText('语文朗读')

    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => {
      expect(mockGetHomework).toHaveBeenLastCalledWith('ABCD1234', { page: 2, page_size: 10 })
    })
  })
})
