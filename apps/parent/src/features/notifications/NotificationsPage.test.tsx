import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { changeAppLocale } from '@teacher-desk/i18n'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import NotificationsPage from './NotificationsPage'
import { getNotifications } from './api'
import type { ParentNotificationItem } from '../../shared/types'

vi.mock('./api', () => ({
  getNotifications: vi.fn(),
}))

const mockGetNotifications = vi.mocked(getNotifications)

const rows: ParentNotificationItem[] = [
  {
    id: 1,
    title: '期中考试安排',
    content: '请提前准备好文具并按时到校参加考试',
    priority: 'urgent',
    is_pinned: true,
    created_at: '2025-11-01T09:00:00',
    creator_name: '张老师',
  },
  {
    id: 2,
    title: '秋游安全须知',
    content: '请各位家长签字后于周五交回回执',
    priority: 'important',
    is_pinned: false,
    created_at: '2025-10-28T14:30:00',
    creator_name: '李老师',
  },
  {
    id: 3,
    title: '常规提醒',
    content: null,
    priority: 'normal',
    is_pinned: false,
    created_at: '2025-10-20T08:00:00',
    creator_name: '王老师',
  },
]

function renderNotifications(locale = 'zh-CN') {
  return renderWithProviders(<NotificationsPage />, { route: '/notifications', locale })
}

describe('NotificationsPage', () => {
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

  it('renders pinned tag, priority badges, creator, date and total count with exact params', async () => {
    mockGetNotifications.mockResolvedValueOnce({ total: 3, notifications: rows })
    renderNotifications()

    expect(await screen.findByText('期中考试安排')).toBeInTheDocument()
    expect(screen.getByText('置顶')).toBeInTheDocument()
    expect(screen.getByText('紧急')).toBeInTheDocument()
    expect(screen.getByText('重要')).toBeInTheDocument()
    expect(screen.getByText('普通')).toBeInTheDocument()
    expect(screen.getByText('共 3 条')).toBeInTheDocument()
    expect(screen.getByText(/张老师/)).toBeInTheDocument()
    expect(mockGetNotifications).toHaveBeenCalledWith('ABCD1234', { page: 1, page_size: 10 })
  })

  it('opens notification detail drawer showing full content and closes it', async () => {
    mockGetNotifications.mockResolvedValueOnce({ total: 2, notifications: rows })
    const user = userEvent.setup()
    renderNotifications()
    await screen.findByText('秋游安全须知')

    await user.click(screen.getByText('秋游安全须知'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/签字后于周五交回回执/)).toBeInTheDocument()
    expect(within(dialog).getByText('重要')).toBeInTheDocument()
    expect(within(dialog).getByText(/李老师/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('falls back to normal priority text and no-content text in detail', async () => {
    mockGetNotifications.mockResolvedValueOnce({
      total: 1,
      notifications: [{ ...rows[2], priority: 'custom-unknown' }],
    })
    const user = userEvent.setup()
    renderNotifications()

    expect(await screen.findByText('普通')).toBeInTheDocument()
    await user.click(screen.getByText('常规提醒'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('暂无内容')).toBeInTheDocument()
    expect(within(dialog).getByText('普通')).toBeInTheDocument()
  })

  it('renders localized Empty state when no notifications', async () => {
    mockGetNotifications.mockResolvedValue({ total: 0, notifications: [] })
    const { unmount } = renderNotifications('zh-CN')
    expect(await screen.findByText('暂无通知')).toBeInTheDocument()
    unmount()

    renderNotifications('en-US')
    expect(await screen.findByText('No notifications')).toBeInTheDocument()
  })

  it('shows network error alert and recovers via retry', async () => {
    mockGetNotifications
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({ total: 1, notifications: [rows[0]] })
    const user = userEvent.setup()
    renderNotifications()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('通知加载失败，请检查网络后重试')
    expect(screen.queryByText('暂无通知')).toBeNull()

    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('期中考试安排')).toBeInTheDocument()
    expect(mockGetNotifications).toHaveBeenCalledTimes(2)
  })

  it('requests page 2 on pagination next', async () => {
    mockGetNotifications.mockResolvedValue({ total: 30, notifications: rows })
    const user = userEvent.setup()
    renderNotifications()
    await screen.findByText('期中考试安排')

    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => {
      expect(mockGetNotifications).toHaveBeenLastCalledWith('ABCD1234', { page: 2, page_size: 10 })
    })
  })
})
