import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import TeachersPage from './TeachersPage'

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

const sampleTeachers = [
  {
    id: 1,
    teacher_name: '王老师',
    course: '数学',
    phone: '13800000001',
    employment_status: '在职',
    created_at: '2026-09-01T08:00:00',
    updated_at: '2026-09-01T08:00:00',
  },
  {
    id: 2,
    teacher_name: '李老师',
    course: '语文',
    phone: null,
    employment_status: '离职',
    created_at: '2026-08-01T08:00:00',
    updated_at: '2026-08-01T08:00:00',
  },
]

const sampleSubjects = [
  { id: 1, name: '数学' },
  { id: 2, name: '语文' },
  { id: 3, name: '英语' },
]

function seedRole(role: string) {
  useAuthStore.setState({
    token: 'tok',
    userInfo: { id: 1, username: 'u', role },
    isLoggedIn: true,
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
  })
}

describe('TeachersPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>

  beforeEach(() => {
    seedRole('admin')
    confirmDialogMock.mockReset()
    confirmDialogMock.mockResolvedValue(true)
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string) => {
      if (url === '/teachers') return Promise.resolve(sampleTeachers)
      if (url === '/subjects') return Promise.resolve(sampleSubjects)
      return Promise.resolve([])
    })
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 3 })
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 1 })
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
  })

  it('loads teachers and subjects on mount and renders rows with localized status badges', async () => {
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    expect(await screen.findByText('王老师')).toBeInTheDocument()
    expect(getSpy).toHaveBeenCalledWith('/teachers', { params: {} })
    expect(getSpy).toHaveBeenCalledWith('/subjects')
    const badges = screen.getAllByText('在职')
    expect(badges.length).toBeGreaterThan(0)
    expect(screen.getAllByText('离职').length).toBeGreaterThan(0)
  })

  it('queries teachers with employment_status and keyword params', async () => {
    const user = userEvent.setup()
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('王老师')

    await user.selectOptions(screen.getByLabelText('在职状态'), '离职')
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/teachers', { params: { employment_status: '离职' } })
    })

    await user.type(screen.getByPlaceholderText('搜索姓名/课程'), '王')
    await user.click(screen.getByRole('button', { name: '查询' }))
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/teachers', {
        params: { employment_status: '离职', keyword: '王' },
      })
    })
  })

  it('queries on Enter key in keyword input', async () => {
    const user = userEvent.setup()
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('王老师')
    await user.type(screen.getByPlaceholderText('搜索姓名/课程'), '数学{Enter}')
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/teachers', { params: { keyword: '数学' } })
    })
  })

  it('toggles status from 在职 to 离职 with confirmation and exact API body', async () => {
    const user = userEvent.setup()
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('王老师')

    const row = screen.getByRole('row', { name: /王老师/ })
    await user.click(within(row).getByRole('button', { name: '设为离职' }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/teachers/1', { employment_status: '离职' })
    })
    expect(confirmDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '在职状态',
        message: expect.stringContaining('王老师'),
      }),
    )
    expect(toastMock.success).toHaveBeenCalledWith('状态已更新')
  })

  it('restores status from 离职 to 在职 on confirm and skips API on cancel', async () => {
    const user = userEvent.setup()
    confirmDialogMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('李老师')

    const row = screen.getByRole('row', { name: /李老师/ })
    await user.click(within(row).getByRole('button', { name: '恢复在职' }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(putSpy).not.toHaveBeenCalled()

    await user.click(within(row).getByRole('button', { name: '恢复在职' }))
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/teachers/2', { employment_status: '在职' })
    })
  })

  it('surfaces referenced-teacher 400 detail inline on delete without double toast', async () => {
    const user = userEvent.setup()
    const detail = '该教师已被 2 条班级科目配置引用，请先在科目管理中取消关联，或将教师改为离职状态'
    deleteSpy.mockRejectedValueOnce({ response: { status: 400, data: { detail } } })
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('王老师')

    const row = screen.getByRole('row', { name: /王老师/ })
    await user.click(within(row).getByRole('button', { name: '删除' }))

    expect(await screen.findByText(detail)).toBeInTheDocument()
    expect(deleteSpy).toHaveBeenCalledWith('/teachers/1')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('creates a teacher with subject-linked course select and defaults to 在职', async () => {
    const user = userEvent.setup()
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('王老师')

    await user.click(screen.getByRole('button', { name: '新增教师' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('教师姓名'), '赵老师')
    await user.selectOptions(within(dialog).getByLabelText('授课课程'), '英语')
    await user.type(within(dialog).getByLabelText('电话'), '13700000000')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/teachers', {
        teacher_name: '赵老师',
        course: '英语',
        phone: '13700000000',
        employment_status: '在职',
      })
    })
    expect(toastMock.success).toHaveBeenCalledWith('新增成功')
  })

  it('validates teacher_name required and resets form on reopen', async () => {
    const user = userEvent.setup()
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('王老师')

    await user.click(screen.getByRole('button', { name: '新增教师' }))
    let dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))
    expect(await within(dialog).findByText('请输入教师姓名')).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    await user.type(within(dialog).getByLabelText('教师姓名'), '草稿')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '新增教师' }))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('教师姓名')).toHaveValue('')
  })

  it('edits a teacher and sends all form fields on update', async () => {
    const user = userEvent.setup()
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('李老师')

    const row = screen.getByRole('row', { name: /李老师/ })
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('教师姓名')).toHaveValue('李老师')
    expect(within(dialog).getByLabelText('在职状态')).toHaveValue('离职')

    await user.selectOptions(within(dialog).getByLabelText('在职状态'), '在职')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/teachers/2', {
        teacher_name: '李老师',
        course: '语文',
        phone: '',
        employment_status: '在职',
      })
    })
  })

  it('hides admin-only buttons and actions column for non-admin roles', async () => {
    seedRole('teacher')
    renderWithProviders(<TeachersPage />, { route: '/teachers' })
    await screen.findByText('王老师')
    expect(screen.queryByRole('button', { name: '新增教师' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: '操作' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '设为离职' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('在职状态')).toBeInTheDocument()
  })
})
