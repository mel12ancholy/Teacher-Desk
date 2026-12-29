import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ensureI18nInitialized, formatDateTime, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import NotificationsPage from './NotificationsPage'
import type { NotificationItem } from './types'

const { confirmDialogMock, toastMock } = vi.hoisted(() => ({
  confirmDialogMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return {
    ...actual,
    confirmDialog: confirmDialogMock,
    toast: toastMock,
  }
})

const t = (key: string, vars?: Record<string, string | number>) =>
  String(vars ? i18n.t(`notifications:${key}`, vars) : i18n.t(`notifications:${key}`))
const tc = (key: string) => String(i18n.t(`common:${key}`))

const classes = [
  { id: 1, name: '初一1班' },
  { id: 2, name: '初一2班' },
]

function seedAuth(role: string, classId: number | null = 1, id = 2) {
  useAuthStore.setState({
    token: 'tok',
    userInfo: { id, username: 'u', real_name: '王老师', role, class_id: classId },
    isLoggedIn: true,
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
    classId: classId ?? undefined,
  })
}

function makeNotification(id: number, partial: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id,
    title: `通知${id}`,
    content: '通知正文内容',
    priority: 'normal',
    is_pinned: false,
    class_id: null,
    created_by: 1,
    created_at: '2026-12-20T08:00:00',
    updated_at: '2026-12-20T08:00:00',
    creator_name: '发布人',
    class_name: null,
    is_read: false,
    ...partial,
  }
}

describe('NotificationsPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>

  let items: NotificationItem[]
  let readIds: Set<number>
  let nextId: number
  let updateError: unknown
  let deleteError: unknown

  function visibleStore(): NotificationItem[] {
    const st = useAuthStore.getState()
    const u = st.userInfo
    const all = items.filter((n) => {
      if (u?.role === 'admin') return true
      if (u?.class_id) return n.class_id === null || n.class_id === u.class_id
      return n.class_id === null
    })
    return all.sort(
      (a, b) => Number(b.is_pinned) - Number(a.is_pinned) || (b.created_at ?? '').localeCompare(a.created_at ?? '') || b.id - a.id,
    )
  }

  function toResponse(n: NotificationItem): NotificationItem {
    return { ...n, is_read: readIds.has(n.id) }
  }

  function rowFor(title: string): HTMLElement {
    const table = screen.getByRole('table', { hidden: true })
    const cell = within(table).getByText(title)
    const tr = cell.closest('tr')
    if (!tr) throw new Error(`No row for ${title}`)
    return tr
  }

  function readPostCalls(): string[] {
    return postSpy.mock.calls.map((c) => String(c[0])).filter((u) => /\/notifications\/\d+\/read$/.test(u))
  }

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    localStorage.clear()
    seedAuth('class_teacher', 1, 2)
    vi.clearAllMocks()
    confirmDialogMock.mockResolvedValue(true)

    items = [
      makeNotification(1, {
        title: '全校放假通知',
        content: '全校师生放假安排\n请注意出行安全',
        class_id: null,
        class_name: null,
        created_by: 1,
        creator_name: '校长',
        priority: 'urgent',
        is_pinned: true,
        created_at: '2026-12-20T08:00:00',
      }),
      makeNotification(2, {
        title: '本班作业提醒',
        class_id: 1,
        class_name: '初一1班',
        created_by: 2,
        creator_name: '王老师',
        priority: 'important',
        created_at: '2026-12-21T08:00:00',
      }),
      makeNotification(3, {
        title: '他人班级通知',
        class_id: 1,
        class_name: '初一1班',
        created_by: 3,
        creator_name: '李老师',
        priority: 'normal',
        created_at: '2026-12-19T08:00:00',
      }),
      makeNotification(4, {
        title: '二班专属通知',
        class_id: 2,
        class_name: '初一2班',
        created_by: 1,
        creator_name: '校长',
        created_at: '2026-12-22T08:00:00',
      }),
    ]
    readIds = new Set([3])
    nextId = 50
    updateError = undefined
    deleteError = undefined

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string, config?: unknown) => {
      const params = ((config as { params?: Record<string, unknown> } | undefined)?.params ?? {}) as Record<string, unknown>
      if (url === '/classes') return Promise.resolve(classes) as never
      if (url === '/notifications') {
        const page = Number(params.page ?? 1)
        const pageSize = Number(params.page_size ?? 20)
        const visible = visibleStore()
        return Promise.resolve({
          total: visible.length,
          unread_count: visible.filter((n) => !readIds.has(n.id)).length,
          data: visible.slice((page - 1) * pageSize, page * pageSize).map(toResponse),
        }) as never
      }
      const detailMatch = /^\/notifications\/(\d+)$/.exec(url)
      if (detailMatch) {
        const found = items.find((n) => n.id === Number(detailMatch[1]))
        if (!found) return Promise.reject({ response: { status: 404, data: { detail: '通知不存在' } } }) as never
        return Promise.resolve(toResponse(found)) as never
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`)) as never
    })

    postSpy = vi.spyOn(apiClient, 'post').mockImplementation((url: string, body?: unknown) => {
      if (url === '/notifications') {
        const data = (body ?? {}) as Record<string, unknown>
        const classId = data.class_id === null || data.class_id === undefined ? null : Number(data.class_id)
        const created = makeNotification(nextId++, {
          title: String(data.title),
          content: (data.content as string | null) ?? null,
          priority: String(data.priority ?? 'normal'),
          is_pinned: Boolean(data.is_pinned),
          class_id: classId,
          class_name: classId ? (classes.find((c) => c.id === classId)?.name ?? null) : null,
          created_by: Number(useAuthStore.getState().userInfo?.id),
          created_at: '2026-12-29T09:00:00',
        })
        items.unshift(created)
        return Promise.resolve({ ...created, is_read: false }) as never
      }
      if (url === '/notifications/mark-all-read') {
        const before = readIds.size
        for (const n of visibleStore()) readIds.add(n.id)
        return Promise.resolve({ message: 'ok', marked_count: readIds.size - before }) as never
      }
      const readMatch = /^\/notifications\/(\d+)\/read$/.exec(url)
      if (readMatch) {
        readIds.add(Number(readMatch[1]))
        return Promise.resolve({ message: 'ok' }) as never
      }
      return Promise.reject(new Error(`Unexpected POST ${url}`)) as never
    })

    putSpy = vi.spyOn(apiClient, 'put').mockImplementation((url: string, body?: unknown) => {
      const id = Number(url.split('/').pop())
      if (updateError) return Promise.reject(updateError) as never
      const found = items.find((n) => n.id === id)
      const data = (body ?? {}) as Record<string, unknown>
      if (found) {
        if (data.title !== undefined && data.title !== null) found.title = String(data.title)
        if (data.content !== undefined && data.content !== null) found.content = data.content as string
        if (data.priority !== undefined && data.priority !== null) found.priority = String(data.priority)
        if (data.is_pinned !== undefined && data.is_pinned !== null) found.is_pinned = Boolean(data.is_pinned)
        if (data.class_id !== undefined && data.class_id !== null) {
          found.class_id = Number(data.class_id) === 0 ? null : Number(data.class_id)
          found.class_name = found.class_id ? (classes.find((c) => c.id === found.class_id)?.name ?? null) : null
        }
        found.updated_at = '2026-12-29T10:00:00'
      }
      // Mirror backend update_notification quirk: it returns is_read=False on PUT response.
      return Promise.resolve({ ...(found as NotificationItem), is_read: false }) as never
    })

    deleteSpy = vi.spyOn(apiClient, 'delete').mockImplementation((url: string) => {
      if (deleteError) return Promise.reject(deleteError) as never
      const id = Number(url.split('/').pop())
      items = items.filter((n) => n.id !== id)
      readIds.delete(id)
      return Promise.resolve({ message: 'ok' }) as never
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.setState({
      token: '',
      userInfo: null,
      isLoggedIn: false,
      isAdmin: false,
      isClassTeacher: false,
      isTeacher: false,
      classId: undefined,
    })
  })

  it('lists visible notifications with server ordering, unread_count field and never calls /unread-count', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')
    expect(getSpy).toHaveBeenCalledWith('/notifications', { params: { page: 1, page_size: 20 } })
    expect(getSpy.mock.calls.every((c) => !String(c[0]).includes('unread-count'))).toBe(true)

    // Non-admin class 1 sees school-wide + class-1 items only (not class 2).
    expect(screen.queryByText('二班专属通知')).toBeNull()
    expect(screen.getByTestId('unread-count-badge')).toHaveTextContent(t('unreadCountBadge', { count: 2 }))

    // Pinned first row despite older created_at.
    const table = screen.getByRole('table')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows[0]).toHaveAttribute('data-pinned', 'true')
    expect(rows[0]).toHaveAttribute('data-read', 'false')

    // Unread vs read title typography distinction.
    expect(screen.getByText('全校放假通知')).toHaveClass('font-semibold')
    expect(screen.getByText('他人班级通知')).toHaveClass('font-normal')
  })

  it('filters by school/class scope and read/unread status on loaded items', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')

    fireEvent.change(screen.getByLabelText(t('scopeFilterLabel')), { target: { value: 'school' } })
    expect(screen.getByText('全校放假通知')).toBeInTheDocument()
    expect(screen.queryByText('本班作业提醒')).toBeNull()

    fireEvent.change(screen.getByLabelText(t('scopeFilterLabel')), { target: { value: 'class' } })
    expect(screen.getByText('本班作业提醒')).toBeInTheDocument()
    expect(screen.queryByText('全校放假通知')).toBeNull()

    fireEvent.change(screen.getByLabelText(t('scopeFilterLabel')), { target: { value: 'all' } })
    fireEvent.change(screen.getByLabelText(t('readFilterLabel')), { target: { value: 'unread' } })
    expect(screen.getByText('本班作业提醒')).toBeInTheDocument()
    expect(screen.queryByText('他人班级通知')).toBeNull()
  })

  it('marks unread notification read on detail view, refreshes unread_count and skips read on already-read item', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')

    fireEvent.click(screen.getByText('全校放假通知'))
    const dialog = await screen.findByRole('dialog', { name: t('detailDialogTitle') })
    expect(within(dialog).getByText(/全校师生放假安排/)).toHaveClass('whitespace-pre-wrap')

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/notifications/1/read'))
    await waitFor(() => expect(screen.getByTestId('unread-count-badge')).toHaveTextContent(t('unreadCountBadge', { count: 1 })))
    await waitFor(() => expect(rowFor('全校放假通知')).toHaveAttribute('data-read', 'true'))

    fireEvent.click(within(dialog).getByRole('button', { name: tc('close') }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('detailDialogTitle') })).toBeNull())

    const callsBefore = readPostCalls().length
    fireEvent.click(screen.getByText('他人班级通知'))
    await screen.findByRole('dialog', { name: t('detailDialogTitle') })
    expect(readPostCalls().length).toBe(callsBefore)
    expect(screen.getByTestId('unread-count-badge')).toHaveTextContent(t('unreadCountBadge', { count: 1 }))
  })

  it('marks single read via button without opening detail dialog (stops row propagation)', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')
    const row = rowFor('全校放假通知')
    fireEvent.click(within(row).getByRole('button', { name: t('markReadButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/notifications/1/read'))
    await waitFor(() => expect(screen.getByTestId('unread-count-badge')).toHaveTextContent(t('unreadCountBadge', { count: 1 })))
    expect(screen.queryByRole('dialog', { name: t('detailDialogTitle') })).toBeNull()
    expect(screen.queryByText(/全校师生放假安排/)).toBeNull()
  })

  it('marks all read via POST /notifications/mark-all-read, refreshes unread count and disables button', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')
    const allBtn = screen.getByRole('button', { name: t('markAllReadButton') })
    expect(allBtn).not.toBeDisabled()

    fireEvent.click(allBtn)
    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/notifications/mark-all-read'))
    await waitFor(() => expect(screen.getByTestId('unread-count-badge')).toHaveTextContent(t('unreadCountBadge', { count: 0 })))
    expect(screen.getByRole('button', { name: t('markAllReadButton') })).toBeDisabled()
    expect(toastMock.success).toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('non-admin publish dialog only offers own class, forces class_id in body and blocks when no class assigned', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')

    fireEvent.click(screen.getByRole('button', { name: t('publishButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    const scopeSelect = within(dialog).getByLabelText(t('scopeLabel')) as HTMLSelectElement
    expect(scopeSelect).toHaveValue('1')
    expect(Array.from(scopeSelect.options).every((o) => o.value !== '')).toBe(true)

    fireEvent.change(within(dialog).getByLabelText(t('titleLabel')), { target: { value: '班级测验' } })
    fireEvent.change(within(dialog).getByLabelText(t('contentLabel')), { target: { value: '明天小测' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/notifications', {
      title: '班级测验',
      content: '明天小测',
      priority: 'normal',
      is_pinned: false,
      class_id: 1,
    }))
    await screen.findByText('班级测验')

    // Non-admin without class_id cannot publish (payload would fail own-class rule).
    act(() => {
      seedAuth('class_teacher', null, 2)
    })
    fireEvent.click(screen.getByRole('button', { name: t('publishButton') }))
    const dialog2 = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    fireEvent.change(within(dialog2).getByLabelText(t('titleLabel')), { target: { value: '无班级通知' } })
    fireEvent.click(within(dialog2).getByRole('button', { name: t('publishSubmitButton') }))
    await within(dialog2).findByText(t('errorOwnClassRequired'))
    expect(postSpy.mock.calls.filter((c) => c[0] === '/notifications').length).toBe(1)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('admin can publish school-wide (class_id=null) or class-wide with pinned and priority fields', async () => {
    seedAuth('admin', null, 1)
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')

    fireEvent.click(screen.getByRole('button', { name: t('publishButton') }))
    let dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    const scopeSelect = within(dialog).getByLabelText(t('scopeLabel')) as HTMLSelectElement
    expect(scopeSelect).not.toBeDisabled()
    expect(Array.from(scopeSelect.options).some((o) => o.value === '')).toBe(true)

    fireEvent.change(within(dialog).getByLabelText(t('titleLabel')), { target: { value: '全校通知A' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/notifications', {
      title: '全校通知A',
      content: null,
      priority: 'normal',
      is_pinned: false,
      class_id: null,
    }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('createDialogTitle') })).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: t('publishButton') }))
    dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('titleLabel')), { target: { value: '二班紧急通知' } })
    fireEvent.change(within(dialog).getByLabelText(t('scopeLabel')), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText(t('priorityLabel')), { target: { value: 'urgent' } })
    fireEvent.click(within(dialog).getByLabelText(t('pinnedLabel')))
    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/notifications', {
      title: '二班紧急通知',
      content: null,
      priority: 'urgent',
      is_pinned: true,
      class_id: 2,
    }))
  })

  it('blocks empty title with FormField error and never calls POST', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')
    fireEvent.click(screen.getByRole('button', { name: t('publishButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))
    await within(dialog).findByText(t('errorTitleRequired'))
    expect(postSpy.mock.calls.filter((c) => c[0] === '/notifications')).toHaveLength(0)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('hides edit/delete for non-creators, shows all for admin, and hides safely when userInfo not loaded', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')
    expect(within(rowFor('全校放假通知')).queryByRole('button', { name: tc('edit') })).toBeNull()
    expect(within(rowFor('全校放假通知')).queryByRole('button', { name: tc('delete') })).toBeNull()
    expect(within(rowFor('他人班级通知')).queryByRole('button', { name: tc('edit') })).toBeNull()
    expect(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('edit') })).toBeInTheDocument()
    expect(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('delete') })).toBeInTheDocument()
    cleanup()

    seedAuth('admin', null, 1)
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')
    expect(within(rowFor('全校放假通知')).getByRole('button', { name: tc('edit') })).toBeInTheDocument()
    expect(within(rowFor('他人班级通知')).getByRole('button', { name: tc('delete') })).toBeInTheDocument()
    cleanup()

    // userInfo not loaded yet (non-admin flags still true): edit/delete hidden safely.
    useAuthStore.setState({ userInfo: null, isAdmin: false, isClassTeacher: true, isTeacher: false })
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('全校放假通知')
    expect(screen.queryByRole('button', { name: tc('edit') })).toBeNull()
    expect(screen.queryByRole('button', { name: tc('delete') })).toBeNull()
  })

  it('edits any notification for admin via GET detail + PUT and school-wide uses class_id=0 sentinel', async () => {
    seedAuth('admin', null, 1)
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('他人班级通知')

    fireEvent.click(within(rowFor('他人班级通知')).getByRole('button', { name: tc('edit') }))
    const dialog = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    expect(getSpy).toHaveBeenCalledWith('/notifications/3')
    expect((within(dialog).getByLabelText(t('titleLabel')) as HTMLInputElement).value).toBe('他人班级通知')
    expect((within(dialog).getByLabelText(t('scopeLabel')) as HTMLSelectElement).value).toBe('1')

    // Change scope from class 1 to school-wide -> sends class_id: 0 sentinel so backend clears class_id.
    fireEvent.change(within(dialog).getByLabelText(t('scopeLabel')), { target: { value: '' } })
    fireEvent.change(within(dialog).getByLabelText(t('titleLabel')), { target: { value: '改为全校通知' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))

    await waitFor(() => expect(putSpy).toHaveBeenCalledWith('/notifications/3', {
      title: '改为全校通知',
      content: '通知正文内容',
      priority: 'normal',
      is_pinned: false,
      class_id: 0,
    }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('editDialogTitle') })).toBeNull())
    await screen.findByText('改为全校通知')
    // Item 3 was already read: list reload restores real is_read=true instead of PUT response is_read:false.
    expect(rowFor('改为全校通知')).toHaveAttribute('data-read', 'true')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('deletes own notification only after confirmDialog and refreshes unread count', async () => {
    confirmDialogMock.mockResolvedValueOnce(false)
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('本班作业提醒')

    fireEvent.click(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('delete') }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(deleteSpy).not.toHaveBeenCalled()

    fireEvent.click(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('delete') }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/notifications/2'))
    await waitFor(() => expect(screen.queryByText('本班作业提醒')).toBeNull())
    expect(screen.getByTestId('unread-count-badge')).toHaveTextContent(t('unreadCountBadge', { count: 1 }))
    expect(toastMock.success).toHaveBeenCalled()
  })

  it('stops row click propagation on edit and delete buttons so detail is not opened or read-marked', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('本班作业提醒')

    fireEvent.click(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('edit') }))
    await screen.findByRole('dialog', { name: t('editDialogTitle') })
    expect(screen.queryByRole('dialog', { name: t('detailDialogTitle') })).toBeNull()
    expect(readPostCalls()).not.toContain('/notifications/2/read')
    fireEvent.click(screen.getByRole('button', { name: tc('close') }))

    fireEvent.click(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('delete') }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/notifications/2'))
    expect(screen.queryByRole('dialog', { name: t('detailDialogTitle') })).toBeNull()
    expect(readPostCalls()).not.toContain('/notifications/2/read')
  })

  it('shows backend 403 detail inline on update/delete/create failures without toast.error', async () => {
    updateError = { response: { status: 403, data: { detail: '只能修改自己的通知' } } }
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('本班作业提醒')

    fireEvent.click(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('edit') }))
    const dialog = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))
    await screen.findByText('只能修改自己的通知')
    expect(screen.getByTestId('notification-form-error')).toHaveTextContent('只能修改自己的通知')
    expect(screen.getByRole('dialog', { name: t('editDialogTitle') })).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: tc('close') }))

    deleteError = { response: { status: 403, data: { detail: '只能删除自己的通知' } } }
    fireEvent.click(within(rowFor('本班作业提醒')).getByRole('button', { name: tc('delete') }))
    await screen.findByTestId('notification-page-error')
    expect(screen.getByTestId('notification-page-error')).toHaveTextContent('只能删除自己的通知')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows concrete class_name in scope column for admin, fallback class lookup, and non-admin own class', async () => {
    items = [
      makeNotification(1, { title: '一班通知', class_id: 1, class_name: '一年级1班', created_by: 1 }),
      makeNotification(2, { title: '二班通知', class_id: 2, class_name: '二年级3班', created_by: 1 }),
      makeNotification(3, { title: '无class_name通知', class_id: 2, class_name: null, created_by: 1 }),
      makeNotification(4, { title: '全校通知', class_id: null, class_name: null, created_by: 1 }),
    ]
    readIds = new Set(items.map((n) => n.id))
    seedAuth('admin', null, 1)
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('一班通知')

    expect(within(rowFor('一班通知')).getByText('一年级1班')).toBeInTheDocument()
    expect(within(rowFor('二班通知')).getByText('二年级3班')).toBeInTheDocument()
    expect(within(rowFor('无class_name通知')).getByText('初一2班')).toBeInTheDocument()
    expect(
      within(rowFor('全校通知')).getByText(t('schoolScopeBadge')),
    ).toBeInTheDocument()
    expect(within(rowFor('一班通知')).queryByText(t('classScopeBadge'))).toBeNull()
    cleanup()

    items = [
      makeNotification(5, { title: '本班提醒', class_id: 1, class_name: '初一1班', created_by: 2 }),
    ]
    seedAuth('class_teacher', 1, 2)
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('本班提醒')
    expect(within(rowFor('本班提醒')).getByText('初一1班')).toBeInTheDocument()
    expect(within(rowFor('本班提醒')).queryByText(t('classScopeBadge'))).toBeNull()
  })

  it('shows class scope, creator_name and formatted created_at in detail dialog', async () => {
    seedAuth('admin', null, 1)
    items = [
      makeNotification(1, {
        title: '详情元信息通知',
        content: '正文',
        class_id: 2,
        class_name: '二年级3班',
        creator_name: '孙老师',
        created_at: '2026-12-24T15:30:00',
        is_read: true,
      }),
    ]
    readIds = new Set([1])
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('详情元信息通知')

    fireEvent.click(screen.getByText('详情元信息通知'))
    const dialog = await screen.findByRole('dialog', { name: t('detailDialogTitle') })
    expect(within(dialog).getByText('二年级3班')).toBeInTheDocument()
    expect(within(dialog).getByText('孙老师')).toBeInTheDocument()
    expect(within(dialog).getByText(t('creatorColumn'))).toBeInTheDocument()
    expect(within(dialog).getByText(t('createdAtColumn'))).toBeInTheDocument()
    expect(
      within(dialog).getByText(formatDateTime('2026-12-24T15:30:00')),
    ).toBeInTheDocument()
  })

  it('clears notification content on edit via content:"" and reloads empty content on reopen', async () => {
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('本班作业提醒')
    fireEvent.click(
      within(rowFor('本班作业提醒')).getByRole('button', { name: tc('edit') }),
    )
    const dialog = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    const box = within(dialog).getByLabelText(t('contentLabel')) as HTMLTextAreaElement
    expect(box.value).toBe('通知正文内容')
    fireEvent.change(box, { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))

    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith('/notifications/2', {
        title: '本班作业提醒',
        content: '',
        priority: 'important',
        is_pinned: false,
        class_id: 1,
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: t('editDialogTitle') })).toBeNull(),
    )
    expect(items.find((n) => n.id === 2)?.content).toBe('')

    fireEvent.click(
      within(rowFor('本班作业提醒')).getByRole('button', { name: tc('edit') }),
    )
    const reopened = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    expect(
      (within(reopened).getByLabelText(t('contentLabel')) as HTMLTextAreaElement).value,
    ).toBe('')
  })

  it('converges page after deleting last item on page 2 (total 21 -> 20) without empty-page deadlock', async () => {
    items = Array.from({ length: 21 }, (_, i) =>
      makeNotification(i + 1, {
        title: `分页通知${i + 1}`,
        class_id: 1,
        class_name: '初一1班',
        created_by: 2,
        created_at: new Date(Date.UTC(2026, 11, 1, 12, 100 - i, 0)).toISOString(),
      }),
    )
    readIds = new Set(items.map((n) => n.id))
    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('分页通知1')
    fireEvent.click(screen.getByRole('button', { name: tc('next') }))
    await screen.findByText('分页通知21')

    fireEvent.click(
      within(rowFor('分页通知21')).getByRole('button', { name: tc('delete') }),
    )
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/notifications/21'))

    await screen.findByText('分页通知1')
    const table = screen.getByRole('table', { hidden: true })
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    const listCalls = getSpy.mock.calls.filter((c) => c[0] === '/notifications')
    expect(
      (listCalls.at(-1)?.[1] as { params: Record<string, unknown> }).params.page,
    ).toBe(1)
  })

  it('reloads current pageRef page (not stale closure page) when deferred /read resolves after paging', async () => {
    items = Array.from({ length: 25 }, (_, i) =>
      makeNotification(i + 1, {
        title: `分页通知${i + 1}`,
        class_id: 1,
        class_name: '初一1班',
        created_by: 2,
        created_at: new Date(Date.UTC(2026, 11, 1, 12, 100 - i, 0)).toISOString(),
      }),
    )
    readIds = new Set()

    let resolveRead!: (value: { message: string }) => void
    const readGate = new Promise<{ message: string }>((resolve) => {
      resolveRead = resolve
    })
    const defaultPost = postSpy.getMockImplementation()!
    postSpy.mockImplementation((url: string, body?: unknown) => {
      if (url === '/notifications/1/read') return readGate as never
      return defaultPost(url, body) as never
    })

    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('分页通知1')
    fireEvent.click(screen.getByText('分页通知1'))
    const dialog = await screen.findByRole('dialog', { name: t('detailDialogTitle') })
    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/notifications/1/read'))

    fireEvent.click(within(dialog).getByRole('button', { name: tc('close') }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: t('detailDialogTitle') })).toBeNull(),
    )
    fireEvent.click(screen.getByRole('button', { name: tc('next') }))
    await screen.findByText('分页通知25')
    expect(screen.queryByText('分页通知1')).toBeNull()

    await act(async () => {
      readIds.add(1)
      resolveRead({ message: 'ok' })
      await readGate
      for (let i = 0; i < 20; i += 1) await Promise.resolve()
    })

    const table = screen.getByRole('table')
    expect(within(table).getByText('分页通知25')).toBeInTheDocument()
    expect(within(table).queryByText('分页通知1')).toBeNull()
    const listCalls = getSpy.mock.calls.filter((c) => c[0] === '/notifications')
    expect(
      (listCalls.at(-1)?.[1] as { params: Record<string, unknown> }).params.page,
    ).toBe(2)
    expect(screen.getByTestId('unread-count-badge')).toHaveTextContent(
      t('unreadCountBadge', { count: 24 }),
    )
  })

  it('ignores stale slower getNotification response when viewing A then B rapidly', async () => {
    items = [
      makeNotification(11, { title: '详情通知A', is_read: true }),
      makeNotification(12, { title: '详情通知B', is_read: true }),
    ]
    readIds = new Set([11, 12])

    let resolveA!: (value: NotificationItem) => void
    let resolveB!: (value: NotificationItem) => void
    const gateA = new Promise<NotificationItem>((resolve) => {
      resolveA = resolve
    })
    const gateB = new Promise<NotificationItem>((resolve) => {
      resolveB = resolve
    })
    const defaultGet = getSpy.getMockImplementation()!
    getSpy.mockImplementation((url: string, config?: unknown) => {
      if (url === '/notifications/11') return gateA as never
      if (url === '/notifications/12') return gateB as never
      return defaultGet(url, config as never) as never
    })

    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('详情通知A')
    fireEvent.click(screen.getByText('详情通知A'))
    fireEvent.click(screen.getByText('详情通知B'))

    await act(async () => {
      resolveB(toResponse(items.find((n) => n.id === 12)!))
      await gateB
      for (let i = 0; i < 10; i += 1) await Promise.resolve()
    })
    const dialog = await screen.findByRole('dialog', { name: t('detailDialogTitle') })
    expect(within(dialog).getByText('详情通知B')).toBeInTheDocument()

    await act(async () => {
      resolveA(toResponse(items.find((n) => n.id === 11)!))
      await gateA
      for (let i = 0; i < 10; i += 1) await Promise.resolve()
    })
    expect(within(dialog).queryByText('详情通知A')).toBeNull()
    expect(within(dialog).getByText('详情通知B')).toBeInTheDocument()
  })

  it('ignores stale slower getNotification response when editing A then B rapidly', async () => {
    seedAuth('admin', null, 1)
    items = [
      makeNotification(21, { title: '编辑通知A' }),
      makeNotification(22, { title: '编辑通知B' }),
    ]
    readIds = new Set([21, 22])

    let resolveA!: (value: NotificationItem) => void
    let resolveB!: (value: NotificationItem) => void
    const gateA = new Promise<NotificationItem>((resolve) => {
      resolveA = resolve
    })
    const gateB = new Promise<NotificationItem>((resolve) => {
      resolveB = resolve
    })
    const defaultGet = getSpy.getMockImplementation()!
    getSpy.mockImplementation((url: string, config?: unknown) => {
      if (url === '/notifications/21') return gateA as never
      if (url === '/notifications/22') return gateB as never
      return defaultGet(url, config as never) as never
    })

    renderWithProviders(<NotificationsPage />, { route: '/notifications' })
    await screen.findByText('编辑通知A')
    fireEvent.click(within(rowFor('编辑通知A')).getByRole('button', { name: tc('edit') }))
    fireEvent.click(within(rowFor('编辑通知B')).getByRole('button', { name: tc('edit') }))

    await act(async () => {
      resolveB(toResponse(items.find((n) => n.id === 22)!))
      await gateB
      for (let i = 0; i < 10; i += 1) await Promise.resolve()
    })
    const dialog = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    expect((within(dialog).getByLabelText(t('titleLabel')) as HTMLInputElement).value).toBe(
      '编辑通知B',
    )

    await act(async () => {
      resolveA(toResponse(items.find((n) => n.id === 21)!))
      await gateA
      for (let i = 0; i < 10; i += 1) await Promise.resolve()
    })
    expect((within(dialog).getByLabelText(t('titleLabel')) as HTMLInputElement).value).toBe(
      '编辑通知B',
    )
  })
})
