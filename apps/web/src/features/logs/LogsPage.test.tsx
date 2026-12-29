import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { toast } from '@teacher-desk/ui'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import LogsPage from './LogsPage'
import zhLogs from '../../../../../packages/i18n/src/locales/zh-CN/logs.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'

const LOG_ROWS = [
  {
    id: 11,
    user_id: 1,
    username: 'admin',
    action: '登录',
    target_type: '认证',
    target_id: null,
    target_name: null,
    details: '用户 admin 登录成功',
    ip_address: '127.0.0.1',
    user_agent: 'Mozilla/5.0',
    result: 'success',
    created_at: '2026-03-01T09:30:45',
  },
  {
    id: 12,
    user_id: null,
    username: null,
    action: '删除',
    target_type: '用户',
    target_id: 9,
    target_name: '张三(zhangsan)',
    details: '删除 用户：张三(zhangsan)',
    ip_address: null,
    user_agent: null,
    result: 'failed',
    created_at: '2026-03-02T10:00:00',
  },
]

describe('LogsPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>

  function mockLogsGet(
    listResponse: unknown = { total: 45, data: LOG_ROWS },
    statsResponse: unknown = { total: 120, today: 5, action_stats: [], target_stats: [] },
  ) {
    return vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/logs') return listResponse as never
      if (url === '/logs/stats/summary') return statsResponse as never
      throw new Error(`Unexpected GET ${url}`)
    })
  }

  function lastLogsParams(): Record<string, unknown> {
    const calls = getSpy.mock.calls.filter(([url]) => url === '/logs')
    expect(calls.length).toBeGreaterThan(0)
    const config = calls[calls.length - 1][1] as { params: Record<string, unknown> }
    return config.params
  }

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

  it('renders exactly two stat cards (today/total), log rows and initial page_size=20 query', async () => {
    getSpy = mockLogsGet()
    renderWithProviders(<LogsPage />, { route: '/logs', locale: 'zh-CN' })

    expect(await screen.findByText('张三(zhangsan)')).toBeInTheDocument()
    expect(screen.getByText(zhLogs.todayLogs)).toBeInTheDocument()
    expect(screen.getByText(zhLogs.totalLogs)).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('120')).toBeInTheDocument()
    expect(screen.getByText(zhLogs.systemUser)).toBeInTheDocument()
    expect(screen.getByText('127.0.0.1')).toBeInTheDocument()

    const row1 = screen.getByText('127.0.0.1').closest('tr')
    expect(row1).not.toBeNull()
    expect(row1?.textContent).toContain('09:30:45')

    const row2 = screen.getByText('张三(zhangsan)').closest('tr')
    expect(row2).not.toBeNull()
    if (row2) {
      expect(within(row2).getByText(zhLogs.failedResult)).toBeInTheDocument()
      expect(within(row2).getByText('-')).toBeInTheDocument()
      expect(row2.textContent).not.toContain('null')
      expect(row2.textContent).not.toContain('undefined')
    }

    expect(getSpy).toHaveBeenCalledWith('/logs/stats/summary')
    await waitFor(() => {
      expect(lastLogsParams()).toEqual({ page: 1, page_size: 20 })
    })
  })

  it('formatLogTime includes seconds and returns empty string for invalid dates', async () => {
    const modulePath = './format'
    const { formatLogTime } = await import(/* @vite-ignore */ modulePath)
    const formatted = formatLogTime('2026-03-01T09:30:45', 'zh-CN')
    expect(formatted).toContain('2026')
    expect(formatted).toContain('09:30:45')
    expect(formatLogTime('not-a-date', 'zh-CN')).toBe('')
    expect(formatLogTime('', 'zh-CN')).toBe('')
  })

  it('passes action, target_type and date range filter params with exact keys and resets page to 1', async () => {
    getSpy = mockLogsGet()
    renderWithProviders(<LogsPage />, { route: '/logs', locale: 'zh-CN' })
    await screen.findByText('张三(zhangsan)')

    fireEvent.change(screen.getByLabelText(zhLogs.actionType), { target: { value: '登录' } })
    await waitFor(() => {
      expect(lastLogsParams()).toEqual({ page: 1, page_size: 20, action: '登录' })
    })

    fireEvent.change(screen.getByLabelText(zhLogs.targetType), { target: { value: '认证' } })
    await waitFor(() => {
      expect(lastLogsParams()).toEqual({ page: 1, page_size: 20, action: '登录', target_type: '认证' })
    })

    fireEvent.change(screen.getByLabelText(zhLogs.startDate), { target: { value: '2026-03-01' } })
    fireEvent.change(screen.getByLabelText(zhLogs.endDate), { target: { value: '2026-03-31' } })
    fireEvent.click(screen.getByRole('button', { name: zhLogs.query }))

    await waitFor(() => {
      expect(lastLogsParams()).toEqual({
        page: 1,
        page_size: 20,
        action: '登录',
        target_type: '认证',
        start_date: '2026-03-01',
        end_date: '2026-03-31',
      })
    })
  })

  it('date filter alone produces start_date and end_date YYYY-MM-DD params', async () => {
    getSpy = mockLogsGet()
    renderWithProviders(<LogsPage />, { route: '/logs', locale: 'zh-CN' })
    await screen.findByText('张三(zhangsan)')

    fireEvent.change(screen.getByLabelText(zhLogs.startDate), { target: { value: '2026-04-10' } })
    fireEvent.change(screen.getByLabelText(zhLogs.endDate), { target: { value: '2026-04-20' } })
    fireEvent.click(screen.getByRole('button', { name: zhLogs.query }))

    await waitFor(() => {
      expect(lastLogsParams()).toEqual({
        page: 1,
        page_size: 20,
        start_date: '2026-04-10',
        end_date: '2026-04-20',
      })
    })
  })

  it('reset button clears filters and reloads page 1 without filter params', async () => {
    getSpy = mockLogsGet()
    renderWithProviders(<LogsPage />, { route: '/logs', locale: 'zh-CN' })
    await screen.findByText('张三(zhangsan)')

    fireEvent.change(screen.getByLabelText(zhLogs.actionType), { target: { value: '删除' } })
    await waitFor(() => {
      expect(lastLogsParams()).toMatchObject({ action: '删除' })
    })
    fireEvent.click(screen.getByRole('button', { name: zhCommon.reset }))

    await waitFor(() => {
      expect(lastLogsParams()).toEqual({ page: 1, page_size: 20 })
    })
    expect((screen.getByLabelText(zhLogs.actionType) as HTMLSelectElement).value).toBe('')
  })

  it('pagination page change and page size change pass correct page and page_size params', async () => {
    getSpy = mockLogsGet()
    renderWithProviders(<LogsPage />, { route: '/logs', locale: 'zh-CN' })
    await screen.findByText('张三(zhangsan)')
    await waitFor(() => {
      expect(lastLogsParams()).toEqual({ page: 1, page_size: 20 })
    })

    fireEvent.click(screen.getByRole('button', { name: '2' }))
    await waitFor(() => {
      expect(lastLogsParams()).toEqual({ page: 2, page_size: 20 })
    })

    fireEvent.change(screen.getByLabelText(zhCommon.pageSize), { target: { value: '50' } })
    await waitFor(() => {
      expect(lastLogsParams()).toEqual({ page: 1, page_size: 50 })
    })
  })

  it('renders empty state when logs data is empty', async () => {
    getSpy = mockLogsGet({ total: 0, data: [] }, { total: 0, today: 0, action_stats: [], target_stats: [] })
    renderWithProviders(<LogsPage />, { route: '/logs', locale: 'zh-CN' })

    expect(await screen.findByText(zhCommon.empty)).toBeInTheDocument()
  })

  it('shows inline error state on 400 failure without extra error toast', async () => {
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/logs') throw { response: { status: 400, data: { detail: 'invalid filter' } } }
      if (url === '/logs/stats/summary') return { total: 0, today: 0, action_stats: [], target_stats: [] } as never
      return [] as never
    })
    renderWithProviders(<LogsPage />, { route: '/logs', locale: 'zh-CN' })

    await screen.findByText(zhLogs.loadLogsFailed)
    expect(screen.getAllByRole('alert').some((el) => el.textContent?.includes('invalid filter'))).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })
})
