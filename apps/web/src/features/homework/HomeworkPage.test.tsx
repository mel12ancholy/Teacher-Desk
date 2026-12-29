import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ensureI18nInitialized, formatDateTime, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import HomeworkPage from './HomeworkPage'
import type { HomeworkItem } from './types'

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
  String(vars ? i18n.t(`homework:${key}`, vars) : i18n.t(`homework:${key}`))
const tc = (key: string) => String(i18n.t(`common:${key}`))

const classes = [
  { id: 1, name: '初一1班' },
  { id: 2, name: '初一2班' },
]
const subjects = [
  { id: 3, name: '数学' },
  { id: 4, name: '语文' },
]

function makeHomework(partial: Partial<HomeworkItem> & { id: number; title: string }): HomeworkItem {
  return {
    content: '课本第10页练习',
    class_id: 1,
    subject_id: 3,
    due_date: '2027-01-10T12:00:00',
    created_by: 1,
    created_at: '2026-12-20T09:00:00',
    updated_at: '2026-12-20T09:00:00',
    class_name: '初一1班',
    subject_name: '数学',
    creator_name: '王老师',
    is_archived: false,
    due_status: 'ongoing',
    ...partial,
  }
}

function seedAuth(role: string, classId: number | null = 1, id = 1) {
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

function homeworkListCalls(getSpy: MockInstance<typeof apiClient.get>) {
  return getSpy.mock.calls
    .filter((c) => c[0] === '/homeworks')
    .map((c) => ((c[1] as { params?: Record<string, unknown> } | undefined)?.params ?? {}))
}

describe('HomeworkPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>

  let store: HomeworkItem[]
  let nextId: number
  let listGetError: unknown
  let createPostError: unknown

  function rowFor(title: string): HTMLElement {
    const table = screen.getByRole('table')
    const cell = within(table).getByText(title)
    const tr = cell.closest('tr')
    if (!tr) throw new Error(`No row for ${title}`)
    return tr
  }

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    localStorage.clear()
    seedAuth('class_teacher', 1)
    vi.clearAllMocks()
    confirmDialogMock.mockResolvedValue(true)

    store = [
      makeHomework({ id: 1, title: '数学练习册P10' }),
      makeHomework({ id: 2, title: '语文背诵', class_id: 2, class_name: '初一2班', subject_id: 4, subject_name: '语文' }),
    ]
    nextId = 100
    listGetError = undefined
    createPostError = undefined

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string, config?: unknown) => {
      const params = ((config as { params?: Record<string, unknown> } | undefined)?.params ?? {}) as Record<string, unknown>
      if (url === '/classes') {
        const isAdminRole = useAuthStore.getState().isAdmin
        const ownClassId = useAuthStore.getState().userInfo?.class_id
        return Promise.resolve(isAdminRole ? classes : classes.filter((c) => c.id === ownClassId)) as never
      }
      if (url === '/subjects') return Promise.resolve(subjects) as never
      if (url === '/homeworks') {
        if (listGetError) return Promise.reject(listGetError) as never
        let rows = store.slice()
        if (params.archived !== undefined && params.archived !== null) {
          const wantArchived = params.archived === true || params.archived === 'true'
          rows = rows.filter((h) => h.is_archived === wantArchived)
        }
        if (params.class_id) rows = rows.filter((h) => h.class_id === Number(params.class_id))
        if (params.subject_id) rows = rows.filter((h) => h.subject_id === Number(params.subject_id))
        const page = Number(params.page ?? 1)
        const pageSize = Number(params.page_size ?? 20)
        return Promise.resolve({
          total: rows.length,
          data: rows.slice((page - 1) * pageSize, page * pageSize),
        }) as never
      }
      const detailMatch = /^\/homeworks\/(\d+)$/.exec(url)
      if (detailMatch) {
        const item = store.find((h) => h.id === Number(detailMatch[1]))
        return item ? (Promise.resolve({ ...item }) as never) : (Promise.reject({ response: { status: 404 } }) as never)
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`)) as never
    })

    postSpy = vi.spyOn(apiClient, 'post').mockImplementation((url: string, body?: unknown) => {
      if (url === '/homeworks') {
        if (createPostError) return Promise.reject(createPostError) as never
        const data = (body ?? {}) as Record<string, unknown>
        const cls = classes.find((c) => c.id === Number(data.class_id))
        const sub = subjects.find((s) => s.id === Number(data.subject_id))
        const created = makeHomework({
          id: nextId++,
          title: String(data.title),
          content: (data.content as string | null) ?? null,
          class_id: Number(data.class_id),
          class_name: cls?.name ?? null,
          subject_id: data.subject_id === null || data.subject_id === undefined ? null : Number(data.subject_id),
          subject_name: sub?.name ?? null,
          due_date: (data.due_date as string | null) ?? null,
        })
        store.unshift(created)
        return Promise.resolve(created) as never
      }
      return Promise.reject(new Error(`Unexpected POST ${url}`)) as never
    })

    putSpy = vi.spyOn(apiClient, 'put').mockImplementation((url: string, body?: unknown) => {
      const data = (body ?? {}) as Record<string, unknown>
      const archiveMatch = /^\/homeworks\/(\d+)\/archive$/.exec(url)
      if (archiveMatch) {
        const item = store.find((h) => h.id === Number(archiveMatch[1]))
        if (item) {
          item.is_archived = Boolean(data.is_archived)
          item.due_status = item.is_archived ? 'archived' : 'ongoing'
        }
        return Promise.resolve({ ...item }) as never
      }
      const updateMatch = /^\/homeworks\/(\d+)$/.exec(url)
      if (updateMatch) {
        const item = store.find((h) => h.id === Number(updateMatch[1]))
        if (item) {
          if (data.title !== undefined && data.title !== null) item.title = String(data.title)
          if (data.content !== undefined && data.content !== null) item.content = data.content as string
          if (data.subject_id !== undefined && data.subject_id !== null) {
            item.subject_id = Number(data.subject_id)
            item.subject_name = subjects.find((s) => s.id === item.subject_id)?.name ?? item.subject_name
          }
          if (data.due_date !== undefined && data.due_date !== null) item.due_date = String(data.due_date)
        }
        return Promise.resolve({ ...item }) as never
      }
      return Promise.reject(new Error(`Unexpected PUT ${url}`)) as never
    })

    deleteSpy = vi.spyOn(apiClient, 'delete').mockImplementation((url: string) => {
      const id = Number(url.split('/').pop())
      store = store.filter((h) => h.id !== id)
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

  it('defaults to unarchived filter (archived=false) on /homeworks with pagination params', async () => {
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')
    expect(homeworkListCalls(getSpy)[0]).toEqual({ page: 1, page_size: 20, archived: false })
    expect(getSpy).toHaveBeenCalledWith('/subjects')
    expect(getSpy).toHaveBeenCalledWith('/classes')
    expect(within(rowFor('数学练习册P10')).getByText(t('dueStatusOngoing'))).toBeInTheDocument()
  })

  it('filters by class, subject and archive status with page reset, and reset restores defaults', async () => {
    seedAuth('admin', null, 1)
    store = Array.from({ length: 25 }, (_, i) =>
      makeHomework({ id: i + 1, title: `作业${i + 1}`, is_archived: i === 0, due_status: i === 0 ? 'archived' : 'ongoing' }),
    )
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('作业2')

    fireEvent.click(screen.getByRole('button', { name: tc('next') }))
    await waitFor(() => expect(homeworkListCalls(getSpy).at(-1)?.page).toBe(2))

    fireEvent.change(screen.getByLabelText(t('classFilterLabel')), { target: { value: '2' } })
    await waitFor(() => expect(homeworkListCalls(getSpy).at(-1)).toEqual({
      page: 1,
      page_size: 20,
      archived: false,
      class_id: 2,
    }))

    fireEvent.change(screen.getByLabelText(t('subjectFilterLabel')), { target: { value: '4' } })
    await waitFor(() => expect(homeworkListCalls(getSpy).at(-1)).toEqual({
      page: 1,
      page_size: 20,
      archived: false,
      class_id: 2,
      subject_id: 4,
    }))

    fireEvent.click(screen.getByRole('radio', { name: t('archivedOption') }))
    await waitFor(() => expect(homeworkListCalls(getSpy).at(-1)).toMatchObject({ archived: true }))

    fireEvent.click(screen.getByRole('radio', { name: t('allArchiveOption') }))
    await waitFor(() => {
      const last = homeworkListCalls(getSpy).at(-1)!
      expect('archived' in last).toBe(false)
    })

    fireEvent.click(screen.getByRole('button', { name: tc('reset') }))
    await waitFor(() => expect(homeworkListCalls(getSpy).at(-1)).toEqual({
      page: 1,
      page_size: 20,
      archived: false,
    }))
  })

  it('renders all five due_status badges distinctly and safe fallback for unknown status', async () => {
    store = [
      makeHomework({ id: 1, title: 'T-archived', is_archived: true, due_status: 'archived' }),
      makeHomework({ id: 2, title: 'T-overdue', due_status: 'overdue' }),
      makeHomework({ id: 3, title: 'T-due_soon', due_status: 'due_soon' }),
      makeHomework({ id: 4, title: 'T-ongoing', due_status: 'ongoing' }),
      makeHomework({ id: 5, title: 'T-no_due', due_date: null, due_status: 'no_due' }),
      makeHomework({ id: 6, title: 'T-unknown', due_status: 'mystery_status' }),
    ]
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    fireEvent.click(screen.getByRole('radio', { name: t('allArchiveOption') }))
    await screen.findByText('T-archived')

    expect(within(rowFor('T-archived')).getByText(t('dueStatusArchived'))).toBeInTheDocument()
    expect(within(rowFor('T-overdue')).getByText(t('dueStatusOverdue'))).toBeInTheDocument()
    expect(within(rowFor('T-due_soon')).getByText(t('dueStatusDueSoon'))).toBeInTheDocument()
    expect(within(rowFor('T-ongoing')).getByText(t('dueStatusOngoing'))).toBeInTheDocument()
    expect(within(rowFor('T-no_due')).getByText(t('dueStatusNoDue'))).toBeInTheDocument()

    const unknownBadge = within(rowFor('T-unknown')).getByText('—')
    expect(unknownBadge).toBeInTheDocument()
    expect(screen.queryByText('mystery_status')).toBeNull()
  })

  it('renders remaining time via i18n messages with overdue, hours, days and no_due handling', async () => {
    const now = Date.now()
    // Leave 1-minute fixture margin so exact Date.now() flooring stays at 2h / 50h across render ticks.
    store = [
      makeHomework({ id: 1, title: 'R-overdue', due_date: new Date(now - 3600_000).toISOString(), due_status: 'overdue' }),
      makeHomework({ id: 2, title: 'R-hours', due_date: new Date(now + 2 * 3600_000 + 60_000).toISOString(), due_status: 'due_soon' }),
      makeHomework({ id: 3, title: 'R-days', due_date: new Date(now + 50 * 3600_000 + 60_000).toISOString(), due_status: 'ongoing' }),
      makeHomework({ id: 4, title: 'R-none', due_date: null, due_status: 'no_due' }),
      makeHomework({ id: 5, title: 'R-archived', is_archived: true, due_date: new Date(now + 2 * 3600_000 + 60_000).toISOString(), due_status: 'archived' }),
    ]
    // Unarchive filter includes R-archived in mock only when archived param omitted; use all filter.
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    fireEvent.click(screen.getByRole('radio', { name: t('allArchiveOption') }))
    await screen.findByText('R-archived')

    expect(within(rowFor('R-overdue')).getByText(t('remainingOverdue'))).toBeInTheDocument()
    expect(within(rowFor('R-hours')).getByText(t('remainingHours', { hours: 2 }))).toBeInTheDocument()
    expect(within(rowFor('R-days')).getByText(t('remainingDays', { days: 2 }))).toBeInTheDocument()
    expect(within(rowFor('R-none')).getByText(t('noDueDate'))).toBeInTheDocument()
    const archivedRow = rowFor('R-archived')
    expect(within(archivedRow).queryByText(t('remainingHours', { hours: 2 }))).toBeNull()
    expect(within(archivedRow).getByText(t('dueStatusArchived'))).toBeInTheDocument()
  })

  it('shows write buttons for staff and hides them for non-staff users', async () => {
    seedAuth('teacher', 1)
    const { unmount } = renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')
    expect(screen.getByRole('button', { name: t('createButton') })).toBeInTheDocument()
    expect(within(rowFor('数学练习册P10')).getByRole('button', { name: tc('edit') })).toBeInTheDocument()
    expect(within(rowFor('数学练习册P10')).getByRole('button', { name: t('archiveButton') })).toBeInTheDocument()
    expect(within(rowFor('数学练习册P10')).getByRole('button', { name: tc('delete') })).toBeInTheDocument()
    unmount()

    seedAuth('student', 1)
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')
    expect(screen.queryByRole('button', { name: t('createButton') })).toBeNull()
    expect(within(rowFor('数学练习册P10')).queryByRole('button', { name: tc('edit') })).toBeNull()
    expect(within(rowFor('数学练习册P10')).queryByRole('button', { name: t('archiveButton') })).toBeNull()
    expect(within(rowFor('数学练习册P10')).queryByRole('button', { name: tc('delete') })).toBeNull()
    expect(within(rowFor('数学练习册P10')).getByRole('button', { name: tc('view') })).toBeInTheDocument()
  })

  it('validates title and class on publish, then POSTs exact body and refreshes list', async () => {
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')
    fireEvent.click(screen.getByRole('button', { name: t('createButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })

    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))
    await within(dialog).findByText(t('errorTitleRequired'))
    expect(within(dialog).getByText(t('errorClassRequired'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText(t('titleLabel')), { target: { value: '英语单词' } })
    fireEvent.change(within(dialog).getByLabelText(t('classLabel')), { target: { value: '1' } })
    fireEvent.change(within(dialog).getByLabelText(t('subjectLabel')), { target: { value: '3' } })
    fireEvent.change(within(dialog).getByLabelText(t('dueDateLabel')), { target: { value: '2026-12-30T12:30' } })
    fireEvent.change(within(dialog).getByLabelText(t('contentLabel')), { target: { value: 'Unit 1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/homeworks', {
      title: '英语单词',
      content: 'Unit 1',
      class_id: 1,
      subject_id: 3,
      due_date: '2026-12-30T12:30:00',
    }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('createDialogTitle') })).toBeNull())
    await screen.findByText('英语单词')
    expect(toastMock.success).toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('edits homework with prefilled values and PUTs HomeworkUpdate fields only (no class_id)', async () => {
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')
    fireEvent.click(within(rowFor('数学练习册P10')).getByRole('button', { name: tc('edit') }))

    const dialog = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    expect((within(dialog).getByLabelText(t('titleLabel')) as HTMLInputElement).value).toBe('数学练习册P10')
    expect((within(dialog).getByLabelText(t('classLabel')) as HTMLSelectElement).disabled).toBe(true)
    expect((within(dialog).getByLabelText(t('subjectLabel')) as HTMLSelectElement).value).toBe('3')
    expect((within(dialog).getByLabelText(t('dueDateLabel')) as HTMLInputElement).value).toBe('2027-01-10T12:00')

    fireEvent.change(within(dialog).getByLabelText(t('titleLabel')), { target: { value: '数学练习册P10-P12' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))

    await waitFor(() => {
      const call = putSpy.mock.calls.find((c) => c[0] === '/homeworks/1')
      expect(call).toBeTruthy()
      const body = call![1] as Record<string, unknown>
      expect(body).toEqual({
        title: '数学练习册P10-P12',
        content: '课本第10页练习',
        subject_id: 3,
        due_date: '2027-01-10T12:00:00',
      })
      expect('class_id' in body).toBe(false)
    })
    await screen.findByText('数学练习册P10-P12')
    expect(toastMock.success).toHaveBeenCalled()
  })

  it('archives only after confirmDialog confirmation and skips request when cancelled', async () => {
    confirmDialogMock.mockResolvedValueOnce(false)
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')

    fireEvent.click(within(rowFor('数学练习册P10')).getByRole('button', { name: t('archiveButton') }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(putSpy).not.toHaveBeenCalled()

    fireEvent.click(within(rowFor('数学练习册P10')).getByRole('button', { name: t('archiveButton') }))
    await waitFor(() => expect(putSpy).toHaveBeenCalledWith('/homeworks/1/archive', { is_archived: true }))
    expect(toastMock.success).toHaveBeenCalled()
  })

  it('unarchives only after confirmDialog confirmation with dedicated unarchive copy', async () => {
    store = [makeHomework({ id: 9, title: '已归档作业', is_archived: true, due_status: 'archived' })]
    confirmDialogMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByRole('radio', { name: t('archivedOption') })
    fireEvent.click(screen.getByRole('radio', { name: t('archivedOption') }))
    await screen.findByText('已归档作业')

    const unarchiveBtn = () =>
      within(rowFor('已归档作业')).getByRole('button', { name: t('unarchiveButton') })

    fireEvent.click(unarchiveBtn())
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(putSpy).not.toHaveBeenCalledWith('/homeworks/9/archive', expect.anything())

    fireEvent.click(unarchiveBtn())
    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith('/homeworks/9/archive', { is_archived: false }),
    )
    expect(confirmDialogMock).toHaveBeenCalledTimes(2)
    expect(confirmDialogMock.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        title: t('unarchiveConfirmTitle'),
        message: t('unarchiveConfirmMessage', { title: '已归档作业' }),
      }),
    )
    expect(confirmDialogMock.mock.calls[0]?.[0]?.title).not.toBe(t('archiveConfirmTitle'))
    expect(toastMock.success).toHaveBeenCalledWith(t('unarchiveSuccess'))
  })

  it('deletes after confirmDialog confirmation via DELETE and refreshes list', async () => {
    confirmDialogMock.mockResolvedValueOnce(false)
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')

    fireEvent.click(within(rowFor('数学练习册P10')).getByRole('button', { name: tc('delete') }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(deleteSpy).not.toHaveBeenCalled()

    fireEvent.click(within(rowFor('数学练习册P10')).getByRole('button', { name: tc('delete') }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/homeworks/1'))
    await waitFor(() => expect(within(screen.getByRole('table')).queryByText('数学练习册P10')).toBeNull())
    expect(toastMock.success).toHaveBeenCalled()
  })

  it('fetches detail on view, restores published-at list column and shows full 7-field detail dialog', async () => {
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')

    const table = screen.getByRole('table')
    expect(within(table).getByText(t('createdAtColumn'))).toBeInTheDocument()
    expect(
      within(rowFor('数学练习册P10')).getByText(formatDateTime('2026-12-20T09:00:00')),
    ).toBeInTheDocument()

    fireEvent.click(within(rowFor('数学练习册P10')).getByRole('button', { name: tc('view') }))

    const dialog = await screen.findByRole('dialog', { name: t('detailDialogTitle') })
    expect(getSpy).toHaveBeenCalledWith('/homeworks/1')
    expect(within(dialog).getByText('课本第10页练习')).toHaveClass('whitespace-pre-wrap')
    expect(within(dialog).getByText(t('classLabel'))).toBeInTheDocument()
    expect(within(dialog).getByText('初一1班')).toBeInTheDocument()
    expect(within(dialog).getByText(t('subjectLabel'))).toBeInTheDocument()
    expect(within(dialog).getByText('数学')).toBeInTheDocument()
    expect(within(dialog).getByText(t('creatorColumn'))).toBeInTheDocument()
    expect(within(dialog).getByText('王老师')).toBeInTheDocument()
    expect(within(dialog).getByText(t('createdAtColumn'))).toBeInTheDocument()
    expect(
      within(dialog).getByText(formatDateTime('2026-12-20T09:00:00')),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(t('dueDateLabel'))).toBeInTheDocument()
  })

  it('shows 400 detail inline in dialog without toast.error and falls back safely for array detail', async () => {
    createPostError = { response: { status: 400, data: { detail: '班级不存在' } } }
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')
    fireEvent.click(screen.getByRole('button', { name: t('createButton') }))
    let dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('titleLabel')), { target: { value: '测试' } })
    fireEvent.change(within(dialog).getByLabelText(t('classLabel')), { target: { value: '1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))

    await screen.findByText('班级不存在')
    expect(screen.getByRole('dialog', { name: t('createDialogTitle') })).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()

    createPostError = {
      response: { status: 422, data: { detail: [{ msg: 'field required', loc: ['body', 'title'] }] } },
      message: 'Network Error',
    }
    fireEvent.click(within(dialog).getByRole('button', { name: t('publishSubmitButton') }))
    await waitFor(() => expect(screen.getByTestId('homework-form-error')).toHaveTextContent(t('saveFailed')))
    expect(screen.getByTestId('homework-form-error').textContent).not.toContain('Network Error')
    dialog = screen.getByRole('dialog', { name: t('createDialogTitle') })
    expect(dialog).toBeInTheDocument()
  })

  it('shows 403 detail inline on list error and fallback on network error without toast.error', async () => {
    listGetError = { response: { status: 403, data: { detail: '无权访问该班级的作业' } }, message: 'Request failed' }
    const { unmount } = renderWithProviders(<HomeworkPage />, { route: '/homework' })
    const alert = await screen.findByTestId('homework-page-error')
    expect(alert).toHaveTextContent('无权访问该班级的作业')
    expect(toastMock.error).not.toHaveBeenCalled()
    unmount()

    listGetError = { message: 'Network Error' }
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByTestId('homework-page-error')
    expect(screen.getByTestId('homework-page-error')).toHaveTextContent(t('listLoadFailed'))
    expect(screen.getByTestId('homework-page-error').textContent).not.toContain('Network Error')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('converges page after archiving the last item on page 2 (total 21 -> 20) instead of empty-page deadlock', async () => {
    store = Array.from({ length: 21 }, (_, i) =>
      makeHomework({ id: i + 1, title: `作业${i + 1}` }),
    )
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('作业1')
    fireEvent.click(screen.getByRole('button', { name: tc('next') }))
    await screen.findByText('作业21')

    fireEvent.click(
      within(rowFor('作业21')).getByRole('button', { name: t('archiveButton') }),
    )
    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith('/homeworks/21/archive', { is_archived: true }),
    )

    await screen.findByText('作业1')
    const table = screen.getByRole('table')
    expect(within(table).queryByText('作业21')).toBeNull()
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    expect(homeworkListCalls(getSpy).at(-1)?.page).toBe(1)
    expect(screen.getByRole('button', { name: tc('prev') })).toBeDisabled()
  })

  it('converges page after deleting the last item on page 2 (total 21 -> 20)', async () => {
    store = Array.from({ length: 21 }, (_, i) =>
      makeHomework({ id: i + 1, title: `作业${i + 1}` }),
    )
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('作业1')
    fireEvent.click(screen.getByRole('button', { name: tc('next') }))
    await screen.findByText('作业21')

    fireEvent.click(
      within(rowFor('作业21')).getByRole('button', { name: tc('delete') }),
    )
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/homeworks/21'))

    await screen.findByText('作业1')
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    expect(homeworkListCalls(getSpy).at(-1)?.page).toBe(1)
  })

  it('converges page and data together when totalPages shrinks 3 -> 2 after deleting last item on page 3', async () => {
    store = Array.from({ length: 41 }, (_, i) =>
      makeHomework({ id: i + 1, title: `作业${i + 1}` }),
    )
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('作业1')
    fireEvent.click(screen.getByRole('button', { name: '3' }))
    await screen.findByText('作业41')

    fireEvent.click(
      within(rowFor('作业41')).getByRole('button', { name: tc('delete') }),
    )
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/homeworks/41'))

    await screen.findByText('作业21')
    const table = screen.getByRole('table')
    expect(within(table).queryByText('作业41')).toBeNull()
    expect(within(table).getByText('作业40')).toBeInTheDocument()
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    expect(homeworkListCalls(getSpy).at(-1)?.page).toBe(2)
  })

  it('clears existing content on edit by sending content:"" and reloads empty content on reopen', async () => {
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('数学练习册P10')
    fireEvent.click(
      within(rowFor('数学练习册P10')).getByRole('button', { name: tc('edit') }),
    )
    const dialog = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    const contentBox = within(dialog).getByLabelText(t('contentLabel')) as HTMLTextAreaElement
    expect(contentBox.value).toBe('课本第10页练习')

    fireEvent.change(contentBox, { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))

    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith('/homeworks/1', {
        title: '数学练习册P10',
        content: '',
        subject_id: 3,
        due_date: '2027-01-10T12:00:00',
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: t('editDialogTitle') })).toBeNull(),
    )
    expect(store.find((h) => h.id === 1)?.content).toBe('')

    fireEvent.click(
      within(rowFor('数学练习册P10')).getByRole('button', { name: tc('edit') }),
    )
    const reopened = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    expect(
      (within(reopened).getByLabelText(t('contentLabel')) as HTMLTextAreaElement).value,
    ).toBe('')
  })

  it('computes remaining time from real Date.now() without 60s rollback at 1h and 24h boundaries', async () => {
    const fixedNow = new Date('2026-12-29T08:00:00.000Z').getTime()
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow)
    store = [
      makeHomework({
        id: 1,
        title: '边界1小时',
        due_date: new Date(fixedNow + 3600_000 + 30_000).toISOString(),
      }),
      makeHomework({
        id: 2,
        title: '边界1天',
        due_date: new Date(fixedNow + 24 * 3600_000 + 30_000).toISOString(),
      }),
    ]
    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('边界1小时')

    expect(
      within(rowFor('边界1小时')).getByText(t('remainingHours', { hours: 1 })),
    ).toBeInTheDocument()
    expect(
      within(rowFor('边界1天')).getByText(t('remainingDays', { days: 1 })),
    ).toBeInTheDocument()
  })

  it('reloads latest page via pageRef after slow mutation await instead of stale closure page', async () => {
    store = Array.from({ length: 40 }, (_, i) =>
      makeHomework({ id: i + 1, title: `作业${i + 1}` }),
    )
    let releaseArchive!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseArchive = resolve
    })
    const basePut = putSpy.getMockImplementation()!
    putSpy.mockImplementation((url: string, body?: unknown) => {
      if (url === '/homeworks/1/archive') {
        return gate.then(() => basePut(url, body)) as never
      }
      return basePut(url, body) as never
    })

    renderWithProviders(<HomeworkPage />, { route: '/homework' })
    await screen.findByText('作业1')
    fireEvent.click(
      within(rowFor('作业1')).getByRole('button', { name: t('archiveButton') }),
    )
    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith('/homeworks/1/archive', { is_archived: true }),
    )

    // User navigates to page 2 while the archive PUT is still in flight.
    fireEvent.click(screen.getByRole('button', { name: tc('next') }))
    await screen.findByText('作业40')

    await act(async () => {
      releaseArchive()
      await gate
      for (let i = 0; i < 15; i += 1) await Promise.resolve()
    })

    await waitFor(() => {
      const table = screen.getByRole('table')
      expect(within(table).getByText('作业22')).toBeInTheDocument()
      expect(within(table).queryByText('作业2')).toBeNull()
    })
    expect(homeworkListCalls(getSpy).at(-1)?.page).toBe(2)
  })
})
