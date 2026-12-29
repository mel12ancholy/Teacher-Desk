import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import ClassesPage from './ClassesPage'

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

const sampleClasses = [
  { id: 1, name: '高一(1)班', grade: 1, student_count: 45, created_at: '2026-09-01T08:00:00' },
  { id: 2, name: '高二(3)班', grade: 2, student_count: 40, created_at: '2026-09-02T08:00:00' },
]

function seedRole(role: string | null) {
  useAuthStore.setState({
    token: role ? 'tok' : '',
    userInfo: role ? { id: 1, username: 'u', role } : null,
    isLoggedIn: Boolean(role),
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
  })
}

describe('ClassesPage', () => {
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
    getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue(sampleClasses)
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 3 })
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 1 })
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
  })

  it('renders class list with student count and formatted date', async () => {
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    expect(await screen.findByText('高一(1)班')).toBeInTheDocument()
    expect(screen.getByText('高二(3)班')).toBeInTheDocument()
    expect(screen.getByText('45')).toBeInTheDocument()
    expect(getSpy).toHaveBeenCalledWith('/classes')
  })

  it('creates a class with name and default grade 1', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    await user.click(screen.getByRole('button', { name: '新增班级' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('班级名称'), '高一(5)班')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/classes', { name: '高一(5)班', grade: 1 })
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith('创建成功')
  })

  it('validates required class name before submitting', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')
    await user.click(screen.getByRole('button', { name: '新增班级' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    expect(await within(dialog).findByText('请输入班级名称')).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('edits class with prefilled name and grade', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    const row = screen.getByRole('row', { name: /高一\(1\)班/ })
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')
    const nameInput = within(dialog).getByLabelText('班级名称')
    expect(nameInput).toHaveValue('高一(1)班')
    expect(within(dialog).getByRole('spinbutton')).toHaveValue('1')

    await user.clear(nameInput)
    await user.type(nameInput, '高一(1)班-改')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/classes/1', { name: '高一(1)班-改', grade: 1 })
    })
    expect(toastMock.success).toHaveBeenCalledWith('修改成功')
  })

  it('asks confirmation before deleting class and deletes on confirm', async () => {
    const user = userEvent.setup()
    confirmDialogMock.mockResolvedValueOnce(true)
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    const row = screen.getByRole('row', { name: /高一\(1\)班/ })
    await user.click(within(row).getByRole('button', { name: '删除' }))

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/classes/1'))
    expect(confirmDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: '确定删除该班级吗?' }),
    )
    expect(toastMock.success).toHaveBeenCalledWith('删除成功')
  })

  it('does not call delete API when confirmation is cancelled', async () => {
    const user = userEvent.setup()
    confirmDialogMock.mockResolvedValueOnce(false)
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    const row = screen.getByRole('row', { name: /高一\(1\)班/ })
    await user.click(within(row).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalled())
    expect(deleteSpy).not.toHaveBeenCalled()
  })

  it('surfaces 400 detail inline when deleting a class that still has students (no double toast)', async () => {
    const user = userEvent.setup()
    deleteSpy.mockRejectedValueOnce({
      response: { status: 400, data: { detail: '该班级下还有学生，无法删除' } },
    })
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    const row = screen.getByRole('row', { name: /高一\(1\)班/ })
    await user.click(within(row).getByRole('button', { name: '删除' }))

    expect(await screen.findByText('该班级下还有学生，无法删除')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('hides admin-only class mutation buttons for non-admin roles', async () => {
    seedRole('class_teacher')
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')
    expect(screen.queryByRole('button', { name: '新增班级' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '删除' })).not.toBeInTheDocument()
  })

  it('resets form state when dialog closes and reopens', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    await user.click(screen.getByRole('button', { name: '新增班级' }))
    let dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('班级名称'), '未保存草稿')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: '新增班级' }))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('班级名称')).toHaveValue('')
    expect(within(dialog).getByRole('spinbutton')).toHaveValue('1')
  })

  it('allows clearing grade without snapping back to 1 and blocks submit with inline error only', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    await user.click(screen.getByRole('button', { name: '新增班级' }))
    const dialog = await screen.findByRole('dialog')
    const gradeInput = within(dialog).getByLabelText('年级')
    expect(gradeInput).toHaveValue('1')

    await user.clear(gradeInput)
    expect(gradeInput).toHaveValue('')

    await user.type(within(dialog).getByLabelText('班级名称'), '高一(6)班')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    expect(await within(dialog).findByText('年级必须为 1-12 的整数')).toBeInTheDocument()
    expect(gradeInput).toHaveValue('')
    expect(postSpy).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('rejects out-of-range and non-integer grades (0, 13, 1.5) on create and edit without requests', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    await user.click(screen.getByRole('button', { name: '新增班级' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('班级名称'), '高一(7)班')
    const gradeInput = within(dialog).getByLabelText('年级')

    for (const value of ['0', '13', '1.5']) {
      fireEvent.change(gradeInput, { target: { value } })
      expect(gradeInput).toHaveValue(value)
      await user.click(within(dialog).getByRole('button', { name: '确认' }))
      expect(postSpy).not.toHaveBeenCalled()
      expect(await within(dialog).findByText('年级必须为 1-12 的整数')).toBeInTheDocument()
      expect(toastMock.error).not.toHaveBeenCalled()
    }

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const row = screen.getByRole('row', { name: /高一\(1\)班/ })
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const editDialog = await screen.findByRole('dialog')
    const editGradeInput = within(editDialog).getByLabelText('年级')
    fireEvent.change(editGradeInput, { target: { value: '13' } })
    await user.click(within(editDialog).getByRole('button', { name: '确认' }))

    expect(putSpy).not.toHaveBeenCalled()
    expect(await within(editDialog).findByText('年级必须为 1-12 的整数')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('accepts boundary grades 1 and 12 and sends them as numbers', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ClassesPage />, { route: '/classes' })
    await screen.findByText('高一(1)班')

    await user.click(screen.getByRole('button', { name: '新增班级' }))
    let dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('班级名称'), '高三(1)班')
    fireEvent.change(within(dialog).getByLabelText('年级'), { target: { value: '12' } })
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/classes', { name: '高三(1)班', grade: 12 })
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: '新增班级' }))
    dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('班级名称'), '一年级(1)班')
    fireEvent.change(within(dialog).getByLabelText('年级'), { target: { value: '1' } })
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenLastCalledWith('/classes', { name: '一年级(1)班', grade: 1 })
    })
  })
})
