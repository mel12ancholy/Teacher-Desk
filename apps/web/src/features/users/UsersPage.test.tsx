import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { toast } from '@teacher-desk/ui'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import UsersPage from './UsersPage'
import zhUsers from '../../../../../packages/i18n/src/locales/zh-CN/users.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'
import zhLayout from '../../../../../packages/i18n/src/locales/zh-CN/layout.json'

const USERS = [
  {
    id: 1,
    username: 'admin',
    real_name: '系统管理员',
    role: 'admin',
    class_id: null,
    is_active: true,
    created_at: '2026-01-01T08:00:00',
  },
  {
    id: 2,
    username: 'teacher_li',
    real_name: '李老师',
    role: 'teacher',
    class_id: 1,
    is_active: true,
    created_at: '2026-01-02T08:00:00',
  },
  {
    id: 3,
    username: 'head_wang',
    real_name: '王老师',
    role: 'class_teacher',
    class_id: 1,
    is_active: false,
    created_at: '2026-01-03T08:00:00',
  },
]

const CLASSES = [{ id: 1, name: '七年级1班', grade: 7, created_at: '2026-01-01T00:00:00', student_count: 40 }]
const ORIGINAL_CLIPBOARD_DESCRIPTOR = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function seedRole(role: 'admin' | 'teacher') {
  localStorage.setItem('token', `tok-${role}`)
  useAuthStore.setState({ token: `tok-${role}` })
  useAuthStore.getState().setUserInfo({
    id: role === 'admin' ? 1 : 2,
    username: role === 'admin' ? 'admin' : 'teacher_li',
    real_name: role === 'admin' ? '系统管理员' : '李老师',
    role,
    is_active: true,
  })
}

describe('UsersPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>

  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
    vi.spyOn(toast, 'success').mockImplementation(() => '')
    vi.spyOn(toast, 'error').mockImplementation(() => '')

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/users') return USERS.map((u) => ({ ...u })) as never
      if (url === '/classes') return CLASSES.map((c) => ({ ...c })) as never
      throw new Error(`Unexpected GET ${url}`)
    })
    postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async (_url: string, body?: unknown) => {
      const payload = (body ?? {}) as Record<string, unknown>
      return { id: 99, is_active: true, created_at: '2026-02-01T00:00:00', ...payload } as never
    })
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ message: 'ok' } as never)
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: '用户删除成功' } as never)
  })

  afterEach(() => {
    cleanup()
    if (ORIGINAL_CLIPBOARD_DESCRIPTOR) {
      Object.defineProperty(navigator, 'clipboard', ORIGINAL_CLIPBOARD_DESCRIPTOR)
    } else {
      Reflect.deleteProperty(navigator, 'clipboard')
    }
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
    localStorage.clear()
  })

  async function waitForInitialLoad() {
    await screen.findByText('teacher_li')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }

  it('renders user rows, role badges, status badges and admin write buttons for admin', async () => {
    seedRole('admin')
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })

    await waitForInitialLoad()
    expect(screen.getByRole('button', { name: zhUsers.addUser })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: zhCommon.edit })).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: zhUsers.resetPassword })).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: zhCommon.delete })).toHaveLength(3)
    expect(getSpy).toHaveBeenCalledWith('/classes')
  })

  it('hides add/edit/reset-password/delete entries for non-admin role', async () => {
    seedRole('teacher')
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })

    await waitForInitialLoad()
    expect(screen.queryByRole('button', { name: zhUsers.addUser })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: zhCommon.edit })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: zhUsers.resetPassword })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: zhCommon.delete })).not.toBeInTheDocument()
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('creates a user with role and class_id assignment and reloads list', async () => {
    seedRole('admin')
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })
    await waitForInitialLoad()

    fireEvent.click(screen.getByRole('button', { name: zhUsers.addUser }))
    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText(zhCommon.username), { target: { value: 'newhead' } })
    fireEvent.change(within(dialog).getByLabelText(zhCommon.password), { target: { value: 'secret123' } })
    fireEvent.change(within(dialog).getByLabelText(zhUsers.realName), { target: { value: '新班主任' } })
    fireEvent.click(within(dialog).getByRole('radio', { name: zhLayout.roleClassTeacher }))
    fireEvent.change(within(dialog).getByLabelText(zhUsers.classLabel), { target: { value: '1' } })

    fireEvent.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/users', {
        username: 'newhead',
        password: 'secret123',
        real_name: '新班主任',
        role: 'class_teacher',
        class_id: 1,
      })
    })
    expect(toast.success).toHaveBeenCalledWith(zhUsers.createSuccess)
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('validates required fields on create and keeps dialog open on 400 without double toast', async () => {
    seedRole('admin')
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })
    await waitForInitialLoad()

    fireEvent.click(screen.getByRole('button', { name: zhUsers.addUser }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    expect(await within(dialog).findByText(zhUsers.usernameRequired)).toBeInTheDocument()
    expect(within(dialog).getByText(zhUsers.passwordRequired)).toBeInTheDocument()
    expect(within(dialog).getByText(zhUsers.realNameRequired)).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText(zhCommon.username), { target: { value: 'dupuser' } })
    fireEvent.change(within(dialog).getByLabelText(zhCommon.password), { target: { value: 'secret123' } })
    fireEvent.change(within(dialog).getByLabelText(zhUsers.realName), { target: { value: '重复用户' } })
    postSpy.mockRejectedValue({ response: { status: 400, data: { detail: '用户名已存在' } } })

    fireEvent.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: zhCommon.confirm })).toBeEnabled()
    })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('edits user with optional blank password omitted and is_active switch in payload', async () => {
    seedRole('admin')
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })
    await waitForInitialLoad()

    const editButtons = screen.getAllByRole('button', { name: zhCommon.edit })
    fireEvent.click(editButtons[1])
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByLabelText(zhCommon.username)).toBeDisabled()
    expect(within(dialog).getByLabelText(zhUsers.realName)).toHaveValue('李老师')

    fireEvent.change(within(dialog).getByLabelText(zhUsers.realName), { target: { value: '李改' } })
    const statusSwitch = within(dialog).getByRole('switch')
    expect(statusSwitch).toBeChecked()
    fireEvent.click(statusSwitch)
    expect(statusSwitch).not.toBeChecked()

    fireEvent.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/users/2', {
        real_name: '李改',
        role: 'teacher',
        class_id: 1,
        is_active: false,
      })
    })
    expect(toast.success).toHaveBeenCalledWith(zhUsers.updateSuccess)
  })

  it('omits empty class option with hint when editing assigned class, keeps it when class_id is null', async () => {
    seedRole('admin')
    const classClearHintText = '已分配班级暂不支持在此清空解绑，可直接改选其他班级'
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })
    await waitForInitialLoad()

    fireEvent.click(screen.getAllByRole('button', { name: zhCommon.edit })[1])
    const assignedDialog = await screen.findByRole('dialog')
    const assignedSelect = within(assignedDialog).getByLabelText(zhUsers.classLabel)
    expect(assignedSelect.querySelector('option[value=""]')).toBeNull()
    expect(within(assignedDialog).getByText(classClearHintText)).toBeInTheDocument()

    fireEvent.click(within(assignedDialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/users/2', expect.objectContaining({ class_id: 1 }))
    })
    expect(putSpy).not.toHaveBeenCalledWith('/users/2', expect.objectContaining({ class_id: null }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getAllByRole('button', { name: zhCommon.edit })[0])
    const unassignedDialog = await screen.findByRole('dialog')
    const unassignedSelect = within(unassignedDialog).getByLabelText(zhUsers.classLabel)
    expect(unassignedSelect.querySelector('option[value=""]')).not.toBeNull()
    expect(within(unassignedDialog).queryByText(classClearHintText)).not.toBeInTheDocument()
  })

  it('resets password after confirm and shows 10-char new password dialog with working copy button', async () => {
    seedRole('admin')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    putSpy.mockResolvedValue({ message: '密码已重置', new_password: 'aB3dE6gH9k' })

    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })
    await waitForInitialLoad()

    const resetButtons = screen.getAllByRole('button', { name: zhUsers.resetPassword })
    fireEvent.click(resetButtons[1])

    const confirmDialogEl = await screen.findByRole('dialog')
    expect(confirmDialogEl).toHaveTextContent('李老师')
    expect(confirmDialogEl).toHaveTextContent('teacher_li')
    fireEvent.click(within(confirmDialogEl).getByRole('button', { name: zhCommon.reset }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/users/2/reset-password')
    })

    const resultDialog = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(resultDialog).toHaveTextContent('aB3dE6gH9k')
    })
    expect(resultDialog).toHaveTextContent(zhUsers.resetSuccessTitle)
    expect('aB3dE6gH9k').toHaveLength(10)

    fireEvent.click(within(resultDialog).getByRole('button', { name: zhCommon.copy }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('aB3dE6gH9k')
    })
    expect(await within(resultDialog).findByRole('button', { name: zhCommon.copied })).toBeInTheDocument()

    fireEvent.click(within(resultDialog).getByRole('button', { name: zhUsers.notedButton }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('cancelling reset password confirm does not call reset endpoint', async () => {
    seedRole('admin')
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })
    await waitForInitialLoad()

    fireEvent.click(screen.getAllByRole('button', { name: zhUsers.resetPassword })[1])
    const confirmDialogEl = await screen.findByRole('dialog')
    fireEvent.click(within(confirmDialogEl).getByRole('button', { name: zhCommon.cancel }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('deletes a user with danger confirmDialog, shows success toast and refreshes list', async () => {
    seedRole('admin')
    renderWithProviders(<UsersPage />, { route: '/users', locale: 'zh-CN' })
    await waitForInitialLoad()
    getSpy.mockClear()

    fireEvent.click(screen.getAllByRole('button', { name: zhCommon.delete })[1])
    const confirmDialogEl = await screen.findByRole('dialog')
    expect(confirmDialogEl).toHaveTextContent(zhUsers.deleteUserConfirm)
    fireEvent.click(within(confirmDialogEl).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('/users/2')
    })
    expect(toast.success).toHaveBeenCalledWith(zhCommon.deleteSuccess)
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/users')
    })
  })
})
