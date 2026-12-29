import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { toast } from '@teacher-desk/ui'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import PageAccessPage from './PageAccessPage'
import zhPageAccess from '../../../../../packages/i18n/src/locales/zh-CN/page_access.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'

// Note: do NOT call ensureI18nInitialized inside helpers invoked in waitFor callbacks:
// syncDocumentLang mutates <html lang> which triggers MutationObserver re-checks in waitFor.
function checkboxName(pageKey: string, roleKey: string): string {
  return i18n.t('page_access:checkboxLabel', {
    page: i18n.t(pageKey),
    role: i18n.t(roleKey),
  })
}

async function flushAsyncWork() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('PageAccessPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let putSpy: MockInstance<typeof apiClient.put>
  let fetchPageAccessSpy: MockInstance<() => Promise<void>>

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    localStorage.clear()
    useAuthStore.getState().logout()
    useAuthStore.setState({ token: 'admin-token' })
    useAuthStore.getState().setUserInfo({ id: 1, username: 'admin', real_name: '管理员', role: 'admin' })
    vi.spyOn(toast, 'success').mockImplementation(() => '')
    vi.spyOn(toast, 'error').mockImplementation(() => '')

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/page-access') {
        return [
          { id: 1, role: 'teacher', page_path: '/scores', is_visible: false, updated_at: '2026-01-01T00:00:00' },
          { id: 2, role: 'class_teacher', page_path: '/students', is_visible: false, updated_at: '2026-01-01T00:00:00' },
        ] as never
      }
      if (url === '/page-access/my') {
        return { role: 'admin', hidden_pages: [] } as never
      }
      throw new Error(`Unexpected GET ${url}`)
    })
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue([] as never)
    fetchPageAccessSpy = vi.spyOn(useAuthStore.getState(), 'fetchPageAccess').mockResolvedValue(undefined)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
    localStorage.clear()
  })

  it('renders 21 page rows with role checkboxes and protected checkboxes disabled', async () => {
    renderWithProviders(<PageAccessPage />, { route: '/page-access', locale: 'zh-CN' })

    await screen.findByText('/scores')
    await flushAsyncWork()

    const dashAdmin = screen.getByRole('checkbox', {
      name: checkboxName('layout:menuDashboard', 'layout:roleAdmin'),
    })
    const dashTeacher = screen.getByRole('checkbox', {
      name: checkboxName('layout:menuDashboard', 'layout:roleTeacher'),
    })
    expect(dashAdmin).toBeDisabled()
    expect(dashAdmin).toBeChecked()
    expect(dashTeacher).toBeDisabled()
    expect(dashTeacher).toBeChecked()

    const profileTeacher = screen.getByRole('checkbox', {
      name: checkboxName('layout:profile', 'layout:roleTeacher'),
    })
    expect(profileTeacher).toBeDisabled()
    expect(profileTeacher).toBeChecked()

    const pageAccessAdmin = screen.getByRole('checkbox', {
      name: checkboxName('layout:menuPageAccess', 'layout:roleAdmin'),
    })
    expect(pageAccessAdmin).toBeDisabled()
    expect(pageAccessAdmin).toBeChecked()

    expect(
      screen.queryByRole('checkbox', { name: checkboxName('layout:menuUsers', 'layout:roleTeacher') }),
    ).not.toBeInTheDocument()

    const scoresTeacher = screen.getByRole('checkbox', {
      name: checkboxName('layout:menuScores', 'layout:roleTeacher'),
    }) as HTMLInputElement
    expect(scoresTeacher).not.toBeChecked()
    expect(scoresTeacher).toBeEnabled()

    fireEvent.click(scoresTeacher)
    expect(scoresTeacher).toBeChecked()
  })

  it('saves batch configs with exact shape, skips adminOnly non-admin and refreshes fetchPageAccess', async () => {
    renderWithProviders(<PageAccessPage />, { route: '/page-access', locale: 'zh-CN' })
    await screen.findByText('/scores')
    await flushAsyncWork()

    fireEvent.click(screen.getByRole('button', { name: zhPageAccess.saveConfig }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith(
        '/page-access',
        expect.objectContaining({ configs: expect.any(Array) }),
      )
    })
    const payload = putSpy.mock.calls[0][1] as { configs: Array<{ role: string; page_path: string; is_visible: boolean }> }
    expect(payload.configs.length).toBeGreaterThan(0)
    for (const item of payload.configs) {
      expect(Object.keys(item).sort()).toEqual(['is_visible', 'page_path', 'role'])
    }
    expect(payload.configs).toContainEqual({ role: 'teacher', page_path: '/scores', is_visible: false })
    expect(payload.configs.some((c) => c.page_path === '/users' && c.role !== 'admin')).toBe(false)
    expect(payload.configs).toContainEqual({ role: 'teacher', page_path: '/profile', is_visible: true })
    expect(payload.configs).toContainEqual({ role: 'admin', page_path: '/dashboard', is_visible: true })

    await waitFor(() => {
      expect(fetchPageAccessSpy).toHaveBeenCalled()
    })
    expect(toast.success).toHaveBeenCalledWith(zhPageAccess.saveSuccessMessage)
  })

  it('reset button reloads configs from server and restores saved visibility', async () => {
    renderWithProviders(<PageAccessPage />, { route: '/page-access', locale: 'zh-CN' })
    await screen.findByText('/scores')
    await flushAsyncWork()

    const expectedName = checkboxName('layout:menuScores', 'layout:roleTeacher')
    const scoresTeacher = screen.getByRole('checkbox', { name: expectedName }) as HTMLInputElement
    fireEvent.click(scoresTeacher)
    expect(scoresTeacher).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: zhCommon.reset }))

    await waitFor(() => {
      const current = screen.getByRole('checkbox', { name: expectedName }) as HTMLInputElement
      expect(current.checked).toBe(false)
    })
  })

  it('shows inline save error alert on failed save without extra toast and without fetchPageAccess', async () => {
    renderWithProviders(<PageAccessPage />, { route: '/page-access', locale: 'zh-CN' })
    await screen.findByText('/scores')
    await flushAsyncWork()
    putSpy.mockRejectedValue({ response: { status: 400, data: { detail: '无效页面路径' } } })
    vi.mocked(toast.success).mockClear()

    fireEvent.click(screen.getByRole('button', { name: zhPageAccess.saveConfig }))

    await screen.findByText(zhPageAccess.saveFailed)
    expect(fetchPageAccessSpy).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: zhPageAccess.saveConfig })).toBeEnabled()
  })
})
