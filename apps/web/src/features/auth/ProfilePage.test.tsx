import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { toast } from '@teacher-desk/ui'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore, type UserInfo } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import ProfilePage from './ProfilePage'
import zhAuth from '../../../../../packages/i18n/src/locales/zh-CN/auth.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'
import zhLayout from '../../../../../packages/i18n/src/locales/zh-CN/layout.json'

const ME: UserInfo = {
  id: 7,
  username: 'wangteacher',
  real_name: '王老师',
  role: 'class_teacher',
  class_id: 3,
  phone: '13800000000',
  is_active: true,
}

describe('ProfilePage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let putSpy: MockInstance<typeof apiClient.put>

  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
    useAuthStore.setState({ token: 'profile-token', isLoggedIn: true })
    useAuthStore.getState().setUserInfo(ME)
    vi.spyOn(toast, 'success').mockImplementation(() => '')
    vi.spyOn(toast, 'error').mockImplementation(() => '')

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/auth/me') return { ...ME } as never
      throw new Error(`Unexpected GET ${url}`)
    })
    putSpy = vi.spyOn(apiClient, 'put').mockImplementation(async (_url: string, body?: unknown) => {
      const payload = (body ?? {}) as Partial<UserInfo>
      return { ...ME, ...payload } as never
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
    localStorage.clear()
  })

  async function renderLoadedProfile() {
    const utils = renderWithProviders(<ProfilePage />, { route: '/profile', locale: 'zh-CN' })
    await waitFor(() => {
      expect(screen.getByLabelText(zhAuth.realName)).toHaveValue('王老师')
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(screen.getByLabelText(zhAuth.phone)).toHaveValue('13800000000')
    return utils
  }

  it('loads /auth/me on mount, syncs setUserInfo and renders basic info with role badge', async () => {
    const setUserInfoSpy = vi.spyOn(useAuthStore.getState(), 'setUserInfo')
    await renderLoadedProfile()

    expect(setUserInfoSpy).toHaveBeenCalledWith(expect.objectContaining({ username: 'wangteacher' }))
    expect(getSpy).toHaveBeenCalledWith('/auth/me')
    expect(screen.getByText('wangteacher')).toBeInTheDocument()
    expect(screen.getByText(zhLayout.roleClassTeacher)).toBeInTheDocument()
    expect(useAuthStore.getState().userInfo?.username).toBe('wangteacher')
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('saves real_name and phone via PUT /auth/profile and syncs setUserInfo', async () => {
    await renderLoadedProfile()
    const setUserInfoSpy = vi.spyOn(useAuthStore.getState(), 'setUserInfo')

    fireEvent.change(screen.getByLabelText(zhAuth.realName), { target: { value: '李主任' } })
    fireEvent.change(screen.getByLabelText(zhAuth.phone), { target: { value: '13911112222' } })
    fireEvent.click(screen.getByRole('button', { name: zhAuth.saveProfile }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/auth/profile', {
        real_name: '李主任',
        phone: '13911112222',
      })
    })
    await waitFor(() => {
      expect(setUserInfoSpy).toHaveBeenCalledWith(
        expect.objectContaining({ real_name: '李主任', phone: '13911112222' }),
      )
    })
    expect(useAuthStore.getState().userInfo?.real_name).toBe('李主任')
    expect(JSON.parse(localStorage.getItem('user') ?? '{}').real_name).toBe('李主任')
    expect(toast.success).toHaveBeenCalledWith(zhAuth.profileSaveSuccess)
  })

  it('validates required real_name before saving profile', async () => {
    await renderLoadedProfile()
    putSpy.mockClear()

    fireEvent.change(screen.getByLabelText(zhAuth.realName), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: zhAuth.saveProfile }))

    expect(await screen.findByText(zhAuth.realNameRequired)).toBeInTheDocument()
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('requires old password before changing password and does not call PUT', async () => {
    await renderLoadedProfile()
    putSpy.mockClear()

    fireEvent.click(screen.getByRole('button', { name: zhCommon.changePassword }))

    expect(await screen.findByText(zhAuth.oldPasswordRequired)).toBeInTheDocument()
    expect(screen.getByText(zhAuth.newPasswordRequired)).toBeInTheDocument()
    expect(screen.getByText(zhAuth.confirmPasswordRequired)).toBeInTheDocument()
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('enforces 6-char minimum new password and matching confirmation', async () => {
    await renderLoadedProfile()
    putSpy.mockClear()

    fireEvent.change(screen.getByLabelText(zhCommon.oldPassword), { target: { value: 'old123' } })
    fireEvent.change(screen.getByLabelText(zhCommon.newPassword), { target: { value: '123' } })
    fireEvent.change(screen.getByLabelText(zhCommon.confirmPassword), { target: { value: '456' } })
    fireEvent.click(screen.getByRole('button', { name: zhCommon.changePassword }))

    expect(await screen.findByText(zhAuth.passwordTooShort)).toBeInTheDocument()
    expect(screen.getByText(zhAuth.passwordMismatch)).toBeInTheDocument()
    expect(putSpy).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(zhCommon.newPassword), { target: { value: 'newpass6' } })
    fireEvent.change(screen.getByLabelText(zhCommon.confirmPassword), { target: { value: 'otherpass6' } })
    fireEvent.click(screen.getByRole('button', { name: zhCommon.changePassword }))

    expect(await screen.findByText(zhAuth.passwordMismatch)).toBeInTheDocument()
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('submits exact old_password/new_password payload, clears fields and shows success toast', async () => {
    await renderLoadedProfile()
    putSpy.mockClear()

    fireEvent.change(screen.getByLabelText(zhCommon.oldPassword), { target: { value: 'old123' } })
    fireEvent.change(screen.getByLabelText(zhCommon.newPassword), { target: { value: 'newpass6' } })
    fireEvent.change(screen.getByLabelText(zhCommon.confirmPassword), { target: { value: 'newpass6' } })
    fireEvent.click(screen.getByRole('button', { name: zhCommon.changePassword }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/auth/profile', {
        old_password: 'old123',
        new_password: 'newpass6',
      })
    })
    expect(putSpy.mock.calls[0][1]).toEqual({
      old_password: 'old123',
      new_password: 'newpass6',
    })
    expect(toast.success).toHaveBeenCalledWith(zhAuth.passwordChangeSuccess)
    await waitFor(() => {
      expect(screen.getByLabelText(zhCommon.oldPassword)).toHaveValue('')
      expect(screen.getByLabelText(zhCommon.newPassword)).toHaveValue('')
      expect(screen.getByLabelText(zhCommon.confirmPassword)).toHaveValue('')
    })
  })

  it('handles 400 wrong old password without double toast or clearing inputs', async () => {
    await renderLoadedProfile()
    const badPwdErr = { response: { status: 400, data: { detail: '旧密码错误' } } }
    putSpy.mockRejectedValue(badPwdErr)
    vi.mocked(toast.success).mockClear()

    fireEvent.change(screen.getByLabelText(zhCommon.oldPassword), { target: { value: 'wrongold' } })
    fireEvent.change(screen.getByLabelText(zhCommon.newPassword), { target: { value: 'newpass6' } })
    fireEvent.change(screen.getByLabelText(zhCommon.confirmPassword), { target: { value: 'newpass6' } })
    fireEvent.click(screen.getByRole('button', { name: zhCommon.changePassword }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalled()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: zhCommon.changePassword })).toBeEnabled()
    })
    expect(screen.getByLabelText(zhCommon.oldPassword)).toHaveValue('wrongold')
    expect(screen.getByLabelText(zhCommon.newPassword)).toHaveValue('newpass6')
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })
})
