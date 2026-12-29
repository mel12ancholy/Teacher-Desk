import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from '@teacher-desk/ui'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import zhSemesters from '../../../../../packages/i18n/src/locales/zh-CN/semesters.json'
import enSemesters from '../../../../../packages/i18n/src/locales/en-US/semesters.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'
import SemestersPage from './SemestersPage'

interface SemesterRow {
  id: number
  name: string
  year: number
  is_active: boolean
  created_at: string
}

function seedRole(role: 'admin' | 'teacher') {
  localStorage.setItem('token', `tok-${role}`)
  useAuthStore.setState({ token: `tok-${role}` })
  useAuthStore.getState().setUserInfo({
    id: role === 'admin' ? 1 : 9,
    username: role,
    role,
    class_id: role === 'admin' ? null : 1,
  })
}

function makeRows(): SemesterRow[] {
  return [
    { id: 3, name: '2025-2', year: 2025, is_active: true, created_at: '2025-02-01T08:00:00' },
    { id: 2, name: '2025-1', year: 2025, is_active: true, created_at: '2025-01-01T08:00:00' },
    { id: 1, name: '2024-1', year: 2024, is_active: true, created_at: '2024-09-01T08:00:00' },
  ]
}

const DEFAULT_INIT_NAMES = ['2024-1', '2024-2', '2025-1', '2025-2']

function installSemesterMocks(initial: SemesterRow[] = makeRows()) {
  const db = initial.map((r) => ({ ...r }))
  const failures = new Map<string, { status: number; detail: string }>()
  let nextId = 10

  const maybeFail = (method: string, url: string) => {
    const fail = failures.get(`${method} ${url}`)
    if (fail) throw { response: { status: fail.status, data: { detail: fail.detail } } }
  }

  const getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
    maybeFail('GET', url)
    if (url === '/semesters') {
      return [...db]
        .sort((a, b) => b.year - a.year || b.name.localeCompare(a.name))
        .map((r) => ({ ...r })) as never
    }
    throw new Error(`Unexpected GET ${url}`)
  })

  const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async (url: string, body?: unknown) => {
    maybeFail('POST', url)
    if (url === '/semesters') {
      const payload = body as { name: string; year: number }
      if (db.some((r) => r.name === payload.name)) {
        throw { response: { status: 400, data: { detail: '学期名称已存在' } } }
      }
      const created: SemesterRow = {
        id: nextId++,
        name: payload.name,
        year: payload.year,
        is_active: true,
        created_at: '2026-03-01T08:00:00',
      }
      db.push(created)
      return { ...created } as never
    }
    if (url === '/semesters/init') {
      for (const name of DEFAULT_INIT_NAMES) {
        if (!db.some((r) => r.name === name)) {
          db.push({
            id: nextId++,
            name,
            year: Number(name.slice(0, 4)),
            is_active: true,
            created_at: '2026-03-01T08:00:00',
          })
        }
      }
      const sorted = [...db].sort((a, b) => b.year - a.year || b.name.localeCompare(a.name))
      return { message: '初始化成功', count: sorted.length, semesters: sorted } as never
    }
    throw new Error(`Unexpected POST ${url}`)
  })

  const putSpy = vi.spyOn(apiClient, 'put').mockImplementation(async (url: string, body?: unknown) => {
    maybeFail('PUT', url)
    const id = Number(url.split('/').pop())
    const row = db.find((r) => r.id === id)
    if (!row) throw { response: { status: 404, data: { detail: '学期不存在' } } }
    const payload = body as { name: string; year: number }
    if (db.some((r) => r.id !== id && r.name === payload.name)) {
      throw { response: { status: 400, data: { detail: '学期名称已存在' } } }
    }
    row.name = payload.name
    row.year = payload.year
    return { ...row } as never
  })

  const deleteSpy = vi.spyOn(apiClient, 'delete').mockImplementation(async (url: string) => {
    maybeFail('DELETE', url)
    const id = Number(url.split('/').pop())
    const index = db.findIndex((r) => r.id === id)
    if (index === -1) throw { response: { status: 404, data: { detail: '学期不存在' } } }
    db.splice(index, 1)
    return { message: '学期删除成功' } as never
  })

  return { getSpy, postSpy, putSpy, deleteSpy, failures, db }
}

async function flushAsync(ms = 25): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

describe('SemestersPage', () => {
  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
    vi.spyOn(toast, 'success').mockImplementation(() => '')
    vi.spyOn(toast, 'error').mockImplementation(() => '')
    vi.spyOn(toast, 'warning').mockImplementation(() => '')
  })

  afterEach(async () => {
    await flushAsync(25)
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
    localStorage.clear()
  })

  it('lists semesters with non-grouped years, active badges and admin write actions', async () => {
    seedRole('admin')
    installSemesterMocks()
    renderWithProviders(<SemestersPage />, { route: '/semesters' })
    await flushAsync()

    expect(await screen.findByText('2024-1')).toBeInTheDocument()
    expect(screen.getByText('2024')).toBeInTheDocument()
    expect(screen.queryByText('2,024')).toBeNull()
    expect(screen.getAllByText(zhSemesters.activeLabel)).toHaveLength(3)
    expect(screen.getByRole('button', { name: zhSemesters.addSemester })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: zhSemesters.initSemesters })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: zhCommon.edit })).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: zhCommon.delete })).toHaveLength(3)
  })

  it('creates a semester with client validation, current-year default and POST { name, year }', async () => {
    seedRole('admin')
    const { postSpy } = installSemesterMocks()
    const user = userEvent.setup()
    const currentYear = new Date().getFullYear()

    renderWithProviders(<SemestersPage />, { route: '/semesters' })
    await flushAsync()
    await screen.findByText('2024-1')

    await user.click(screen.getByRole('button', { name: zhSemesters.addSemester }))
    const dialog = await screen.findByRole('dialog', { name: zhSemesters.addSemester })
    expect(within(dialog).getByLabelText(zhSemesters.yearLabel)).toHaveValue(String(currentYear))

    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    expect(await within(dialog).findByText(zhSemesters.semesterNameRequired)).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalledWith('/semesters', expect.anything())

    await user.type(within(dialog).getByLabelText(zhSemesters.semesterName), '2026-1')
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/semesters', { name: '2026-1', year: currentYear })
      expect(toast.success).toHaveBeenCalledWith(zhSemesters.semesterCreated)
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('2026-1')).toBeInTheDocument()
  })

  it('updates a semester via PUT and shows duplicate-name 400 detail inside dialog without duplicate toast', async () => {
    seedRole('admin')
    const { putSpy } = installSemesterMocks()
    const user = userEvent.setup()

    renderWithProviders(<SemestersPage />, { route: '/semesters' })
    await flushAsync()
    const row = (await screen.findByText('2025-1')).closest('tr')!
    await user.click(within(row).getByRole('button', { name: zhCommon.edit }))

    const dialog = await screen.findByRole('dialog', { name: zhSemesters.editSemester })
    const nameInput = within(dialog).getByLabelText(zhSemesters.semesterName)
    expect(nameInput).toHaveValue('2025-1')

    // Duplicate with existing 2024-1 -> backend 400 detail.
    await user.clear(nameInput)
    await user.type(nameInput, '2024-1')
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    expect(await within(dialog).findByText('学期名称已存在')).toBeInTheDocument()
    expect(putSpy).toHaveBeenCalledWith('/semesters/2', { name: '2024-1', year: 2025 })
    expect(toast.success).not.toHaveBeenCalledWith(zhSemesters.semesterUpdated)
    expect(toast.error).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await user.clear(nameInput)
    await user.type(nameInput, '2025-秋季')
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/semesters/2', { name: '2025-秋季', year: 2025 })
      expect(toast.success).toHaveBeenCalledWith(zhSemesters.semesterUpdated)
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('2025-秋季')).toBeInTheDocument()
  })

  it('init semesters respects cancel vs confirm on confirmDialog and calls POST /semesters/init only once confirmed', async () => {
    seedRole('admin')
    const { postSpy } = installSemesterMocks()
    const user = userEvent.setup()

    renderWithProviders(<SemestersPage />, { route: '/semesters' })
    await flushAsync()
    await screen.findByText('2024-1')

    // Cancel branch: confirmDialog resolves false -> no request.
    await user.click(screen.getByRole('button', { name: zhSemesters.initSemesters }))
    let confirmBox = await screen.findByRole('dialog', { name: zhSemesters.initSemestersTitle })
    expect(confirmBox).toHaveTextContent(zhSemesters.initSemestersConfirm)
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(postSpy.mock.calls.filter((c) => c[0] === '/semesters/init')).toHaveLength(0)

    // Confirm branch: POST /semesters/init (single arg) and list refreshed.
    await user.click(screen.getByRole('button', { name: zhSemesters.initSemesters }))
    confirmBox = await screen.findByRole('dialog', { name: zhSemesters.initSemestersTitle })
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(postSpy.mock.calls.filter((c) => c[0] === '/semesters/init')).toHaveLength(1)
    })
    const initCall = postSpy.mock.calls.find((c) => c[0] === '/semesters/init')!
    expect(initCall).toEqual(['/semesters/init'])
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(zhSemesters.initSuccess.replace('{count}', String(4)))
    })
    expect(await screen.findByText('2024-2')).toBeInTheDocument()
  })

  it('deletes after confirm and shows backend 400 detail for semesters with conduct detail rows', async () => {
    seedRole('admin')
    const { deleteSpy, failures } = installSemesterMocks()
    const user = userEvent.setup()
    const detail =
      '该学期已有 6 条超行分明细记录，请先在「超行分管理」中删除该学期的记录后再删除学期'

    renderWithProviders(<SemestersPage />, { route: '/semesters' })
    await flushAsync()
    await screen.findByText('2025-1')

    // Cancel delete.
    let row = screen.getByText('2025-1').closest('tr')!
    await user.click(within(row).getByRole('button', { name: zhCommon.delete }))
    let confirmBox = await screen.findByRole('dialog')
    expect(confirmBox).toHaveTextContent(zhSemesters.deleteSemesterConfirm)
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(deleteSpy).not.toHaveBeenCalled()

    // Confirmed delete -> 400 detail displayed inline, no extra error toast, row kept.
    failures.set('DELETE /semesters/2', { status: 400, detail })
    row = screen.getByText('2025-1').closest('tr')!
    await user.click(within(row).getByRole('button', { name: zhCommon.delete }))
    confirmBox = await screen.findByRole('dialog')
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.delete }))

    expect(await screen.findByText(detail)).toBeInTheDocument()
    expect(deleteSpy).toHaveBeenCalledWith('/semesters/2')
    expect(toast.error).not.toHaveBeenCalled()
    expect(screen.getByText('2025-1')).toBeInTheDocument()

    // Unblocked delete succeeds and removes row.
    failures.delete('DELETE /semesters/2')
    await user.click(within(screen.getByText('2025-1').closest('tr')!).getByRole('button', { name: zhCommon.delete }))
    confirmBox = await screen.findByRole('dialog')
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.delete }))
    await waitFor(() => expect(screen.queryByText('2025-1')).toBeNull())
    expect(toast.success).toHaveBeenCalledWith(zhCommon.deleteSuccess)
  })

  it('non-admin sees read-only semesters without create/edit/delete/init buttons', async () => {
    seedRole('teacher')
    installSemesterMocks()
    renderWithProviders(<SemestersPage />, { route: '/semesters' })
    await flushAsync()

    await screen.findByText('2025-1')
    expect(screen.getAllByText(zhSemesters.activeLabel)).toHaveLength(3)
    expect(screen.queryByRole('button', { name: zhSemesters.addSemester })).toBeNull()
    expect(screen.queryByRole('button', { name: zhSemesters.initSemesters })).toBeNull()
    expect(screen.queryByRole('button', { name: zhCommon.edit })).toBeNull()
    expect(screen.queryByRole('button', { name: zhCommon.delete })).toBeNull()
  })

  it('renders English UI under en-US', async () => {
    seedRole('admin')
    installSemesterMocks()
    renderWithProviders(<SemestersPage />, { route: '/semesters', locale: 'en-US' })
    await flushAsync()

    expect(await screen.findByRole('heading', { name: enSemesters.pageTitle })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: enSemesters.addSemester })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: enSemesters.initSemesters })).toBeInTheDocument()
  })
})
