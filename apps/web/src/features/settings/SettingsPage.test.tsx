import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { toast } from '@teacher-desk/ui'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import zhSettings from '../../../../../packages/i18n/src/locales/zh-CN/settings.json'
import enSettings from '../../../../../packages/i18n/src/locales/en-US/settings.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'
import enCommon from '../../../../../packages/i18n/src/locales/en-US/common.json'
import SettingsPage from './SettingsPage'
import { MAX_IMAGE_SIZE_BYTES } from './validation'

interface SettingDbRow {
  id: number
  setting_key: string
  setting_value: string | null
  description: string | null
  created_at: string
  updated_at: string
}

function makeSettingRows(overrides: Record<string, string | null> = {}): SettingDbRow[] {
  const values: Record<string, string | null> = {
    system_name: '测试中学',
    system_intro: '测试简介',
    system_logo: 'https://example.com/logo.png',
    login_background: 'https://example.com/bg.jpg',
    copyright: '© 2026 测试中学',
    use_bing_background: 'true',
    ...overrides,
  }
  return Object.entries(values).map(([key, value], index) => ({
    id: index + 1,
    setting_key: key,
    setting_value: value,
    description: null,
    created_at: '2026-01-01T00:00:00',
    updated_at: '2026-01-01T00:00:00',
  }))
}

function seedRole(role: 'admin' | 'teacher') {
  localStorage.setItem('token', `tok-${role}`)
  useAuthStore.setState({ token: `tok-${role}` })
  useAuthStore.getState().setUserInfo({
    id: role === 'admin' ? 1 : 7,
    username: role,
    role,
    class_id: role === 'admin' ? null : 1,
  })
}

const BACKEND_PUBLIC_DEFAULTS = {
  system_name: 'DD-CLASS 班级管理系统',
  system_intro: '一个现代化的班级管理系统',
  system_logo: '',
  login_background: '',
  copyright: '© 2024 DD-CLASS',
  use_bing_background: 'true',
}

function installSettingsMocks(initialRows: SettingDbRow[] = makeSettingRows()) {
  // Single source of truth for DB rows: a real Map keyed by setting_key.
  const dbMap = new Map<string, string | null>(
    initialRows.map((r) => [r.setting_key, r.setting_value]),
  )
  const orderedKeys = initialRows.map((r) => r.setting_key)
  const idByKey = new Map(initialRows.map((r) => [r.setting_key, r.id]))

  function derivePublic(): Record<string, unknown> {
    // Mirrors backend /settings/public: settings_dict.get(key, default).
    return {
      system_name: dbMap.get('system_name') ?? BACKEND_PUBLIC_DEFAULTS.system_name,
      system_intro: dbMap.get('system_intro') ?? BACKEND_PUBLIC_DEFAULTS.system_intro,
      system_logo: dbMap.get('system_logo') ?? '',
      login_background: dbMap.get('login_background') ?? '',
      copyright: dbMap.get('copyright') ?? BACKEND_PUBLIC_DEFAULTS.copyright,
      use_bing_background:
        String(dbMap.get('use_bing_background') ?? BACKEND_PUBLIC_DEFAULTS.use_bing_background).toLowerCase() ===
        'true',
    }
  }

  const state = {
    bingUrl: 'https://www.bing.com/bing-day.jpg',
    failBatch: null as { status: number; detail: string } | null,
    lastPublicResponse: null as Record<string, unknown> | null,
    // Optional custom batch plan to simulate non-upsert / partial / malformed responses.
    customBatch: null as null | ((payload: Record<string, string>) => {
      updated: unknown
      writtenKeys: string[]
    }),
  }
  const order: string[] = []

  const getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
    order.push(`GET ${url}`)
    if (url === '/settings/all') {
      return orderedKeys
        .filter((key) => dbMap.has(key))
        .map((key, idx) => ({
          id: idByKey.get(key) ?? idx + 1,
          setting_key: key,
          setting_value: dbMap.get(key) ?? null,
          description: null,
          created_at: '2026-01-01T00:00:00',
          updated_at: '2026-01-01T00:00:00',
        })) as never
    }
    if (url === '/bing-background') return { url: state.bingUrl } as never
    if (url === '/settings/public') {
      state.lastPublicResponse = derivePublic()
      return { ...state.lastPublicResponse } as never
    }
    throw new Error(`Unexpected GET ${url}`)
  })

  const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async (url: string, body?: unknown) => {
    order.push(`POST ${url}`)
    if (url !== '/settings/batch-update') throw new Error(`Unexpected POST ${url}`)
    if (state.failBatch) {
      throw { response: { status: state.failBatch.status, data: { detail: state.failBatch.detail } } }
    }
    const payload = body as Record<string, string>
    const plan = state.customBatch
      ? state.customBatch(payload)
      : { updated: Object.keys(payload) as unknown, writtenKeys: Object.keys(payload) }

    // Default mirrors backend upsert (get-or-create); custom plans write only their declared writtenKeys.
    for (const key of plan.writtenKeys) {
      if (!Object.prototype.hasOwnProperty.call(payload, key)) continue
      dbMap.set(key, payload[key])
      if (!orderedKeys.includes(key)) {
        orderedKeys.push(key)
        idByKey.set(key, orderedKeys.length)
      }
    }
    return { message: '批量更新完成', updated: plan.updated } as never
  })

  return { getSpy, postSpy, dbMap, state, order }
}

function getInput(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement
}

async function flushAsync(ms = 25): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

describe('SettingsPage', () => {
  const previousTitle = document.title

  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
    document.title = previousTitle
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
    document.title = previousTitle
  })

  it('loads public settings rows for admin, fills six fields and renders logo and background previews', async () => {
    seedRole('admin')
    installSettingsMocks(makeSettingRows({ use_bing_background: 'false' }))
    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()

    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))
    expect(getInput(zhSettings.systemIntro).value).toBe('测试简介')
    expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png')
    expect(getInput(zhSettings.loginBackground).value).toBe('https://example.com/bg.jpg')
    expect(getInput(zhSettings.copyrightLabel).value).toBe('© 2026 测试中学')

    expect(screen.getByRole('switch', { name: zhSettings.bingDailyImage })).toHaveAttribute('aria-checked', 'false')
    expect(getInput(zhSettings.loginBackground)).toBeEnabled()
    for (const img of screen.getAllByAltText(zhSettings.systemLogo)) {
      expect(img).toHaveAttribute('src', 'https://example.com/logo.png')
    }
    expect(screen.getByAltText(zhSettings.loginBackground)).toHaveAttribute(
      'src',
      'https://example.com/bg.jpg',
    )
  })

  it('non-admin sees noPermission notice with no form controls and makes zero settings requests', async () => {
    seedRole('teacher')
    const { getSpy } = installSettingsMocks()
    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()

    expect(await screen.findByText(zhCommon.noPermission)).toBeInTheDocument()
    expect(getSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: zhSettings.saveSettings })).toBeNull()
    expect(screen.queryByRole('button', { name: zhCommon.reset })).toBeNull()
  })

  it('saves six fields to batch-update (string bing flag) and refreshes authStore systemSettings, localStorage and document.title', async () => {
    seedRole('admin')
    const { getSpy, postSpy, state, order } = installSettingsMocks(
      makeSettingRows({ use_bing_background: 'true' }),
    )
    document.title = '旧标题'
    useAuthStore.setState({ systemSettings: { system_name: '旧系统' } })
    localStorage.setItem('system_settings', JSON.stringify({ system_name: '旧系统' }))

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))

    const user = userEvent.setup()
    await user.clear(getInput(zhSettings.systemName))
    await user.type(getInput(zhSettings.systemName), '明德实验中学')
    await user.type(getInput(zhSettings.systemIntro), '（新）')

    const bingSwitch = screen.getByRole('switch', { name: zhSettings.bingDailyImage })
    expect(bingSwitch).toHaveAttribute('aria-checked', 'true')
    await user.click(bingSwitch)
    expect(bingSwitch).toHaveAttribute('aria-checked', 'false')
    expect(getInput(zhSettings.loginBackground)).toBeEnabled()

    await user.click(screen.getByRole('button', { name: zhSettings.saveSettings }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/settings/batch-update', {
        system_name: '明德实验中学',
        system_intro: '测试简介（新）',
        system_logo: 'https://example.com/logo.png',
        login_background: 'https://example.com/bg.jpg',
        copyright: '© 2026 测试中学',
        use_bing_background: 'false',
      })
    })

    // Real useAuthStore.fetchSystemSettings must run and sync store + localStorage + document.title.
    await waitFor(() => {
      expect(document.title).toBe('明德实验中学')
      expect(toast.success).toHaveBeenCalledWith(zhSettings.settingsSaved)
    })
    expect(getSpy).toHaveBeenCalledWith('/settings/public')
    expect(useAuthStore.getState().systemSettings).toEqual(state.lastPublicResponse)
    expect(useAuthStore.getState().systemSettings?.system_name).toBe('明德实验中学')
    expect(useAuthStore.getState().systemSettings?.use_bing_background).toBe(false)
    expect(JSON.parse(localStorage.getItem('system_settings') ?? 'null')).toEqual(state.lastPublicResponse)

    const postIndex = order.lastIndexOf('POST /settings/batch-update')
    const publicIndex = order.lastIndexOf('GET /settings/public')
    expect(postIndex).toBeGreaterThanOrEqual(0)
    expect(publicIndex).toBeGreaterThan(postIndex)
  })

  it('shows backend batch-save failure detail inline without calling public refresh or extra error toast', async () => {
    seedRole('admin')
    const { getSpy, postSpy, state } = installSettingsMocks()
    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))

    state.failBatch = { status: 403, detail: '只有管理员可以修改系统设置' }
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: zhSettings.saveSettings }))

    expect(await screen.findByText('只有管理员可以修改系统设置')).toBeInTheDocument()
    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(getSpy).not.toHaveBeenCalledWith('/settings/public')
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('0 writes (updated: []) show keep-input warning without success toast, keep inputs/logo preview, and reset restores pre-save baseline', async () => {
    seedRole('admin')
    const { state, postSpy } = installSettingsMocks(
      makeSettingRows({ use_bing_background: 'false' }),
    )
    state.customBatch = () => ({ updated: [], writtenKeys: [] })

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))
    document.title = '测试中学'

    const user = userEvent.setup()
    await user.clear(getInput(zhSettings.systemName))
    await user.type(getInput(zhSettings.systemName), '未保存校名')
    await user.clear(getInput(zhSettings.systemIntro))
    await user.type(getInput(zhSettings.systemIntro), '未保存简介')
    await user.clear(getInput(zhSettings.systemLogo))
    await user.type(getInput(zhSettings.systemLogo), 'https://example.com/unsaved-logo.png')
    await user.clear(getInput(zhSettings.loginBackground))
    await user.type(getInput(zhSettings.loginBackground), 'https://example.com/unsaved-bg.jpg')
    await user.clear(getInput(zhSettings.copyrightLabel))
    await user.type(getInput(zhSettings.copyrightLabel), '未保存版权')

    await user.click(screen.getByRole('button', { name: zhSettings.saveSettings }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(zhSettings.saveFailedKeepInput)
    })
    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()

    // Form inputs and logo preview still show user input; global title reflects persisted server value.
    expect(getInput(zhSettings.systemName).value).toBe('未保存校名')
    expect(getInput(zhSettings.systemIntro).value).toBe('未保存简介')
    expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/unsaved-logo.png')
    expect(getInput(zhSettings.loginBackground).value).toBe('https://example.com/unsaved-bg.jpg')
    expect(getInput(zhSettings.copyrightLabel).value).toBe('未保存版权')
    for (const img of screen.getAllByAltText(zhSettings.systemLogo)) {
      expect(img).toHaveAttribute('src', 'https://example.com/unsaved-logo.png')
    }
    expect(document.title).toBe('测试中学')

    // Reset returns to pre-save effective baseline (originalForm), not unsaved input.
    await user.click(screen.getByRole('button', { name: zhCommon.reset }))
    expect(getInput(zhSettings.systemName).value).toBe('测试中学')
    expect(getInput(zhSettings.systemIntro).value).toBe('测试简介')
    expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png')
    expect(getInput(zhSettings.loginBackground).value).toBe('https://example.com/bg.jpg')
    expect(getInput(zhSettings.copyrightLabel).value).toBe('© 2026 测试中学')
    expect(screen.getByRole('switch', { name: zhSettings.bingDailyImage })).toHaveAttribute('aria-checked', 'false')
    for (const img of screen.getAllByAltText(zhSettings.systemLogo)) {
      expect(img).toHaveAttribute('src', 'https://example.com/logo.png')
    }
  })

  it('partial write (5/6, missing copyright) updates written fields from refreshed values, keeps unsaved copyright input, and skips full success toast', async () => {
    seedRole('admin')
    const { state } = installSettingsMocks()
    state.customBatch = (payload) => {
      const writtenKeys = Object.keys(payload).filter((key) => key !== 'copyright')
      return { updated: writtenKeys, writtenKeys }
    }

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))

    const user = userEvent.setup()
    await user.clear(getInput(zhSettings.systemName))
    await user.type(getInput(zhSettings.systemName), '部分保存新校名')
    await user.clear(getInput(zhSettings.copyrightLabel))
    await user.type(getInput(zhSettings.copyrightLabel), '未保存的新版权')

    await user.click(screen.getByRole('button', { name: zhSettings.saveSettings }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('5/6')
    })
    expect(toast.success).not.toHaveBeenCalledWith(zhSettings.settingsSaved)
    expect(toast.success).not.toHaveBeenCalled()
    expect(getInput(zhSettings.systemName).value).toBe('部分保存新校名')
    expect(getInput(zhSettings.copyrightLabel).value).toBe('未保存的新版权')

    // Reset restores updated keys to their newly persisted value and unsaved keys to prior baseline.
    await user.click(screen.getByRole('button', { name: zhCommon.reset }))
    expect(getInput(zhSettings.systemName).value).toBe('部分保存新校名')
    expect(getInput(zhSettings.copyrightLabel).value).toBe('© 2026 测试中学')
  })

  it('treats non-array / missing updated and unknown-only keys as 0 valid writes without success toast', async () => {
    seedRole('admin')
    const { state } = installSettingsMocks()

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))
    const user = userEvent.setup()

    for (const badUpdated of ['all-ok', undefined, null, { length: 6 }, ['unknown_key_only']]) {
      state.customBatch = () => ({ updated: badUpdated, writtenKeys: [] })
      await user.click(screen.getByRole('button', { name: zhSettings.saveSettings }))
      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toBe(zhSettings.saveFailedKeepInput)
      })
      expect(toast.success).not.toHaveBeenCalled()
    }
  })

  it('blocks save with inline error when system_name is blank and does not POST', async () => {
    seedRole('admin')
    const { postSpy } = installSettingsMocks()

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))

    const user = userEvent.setup()
    await user.clear(getInput(zhSettings.systemName))
    await user.type(getInput(zhSettings.systemName), '   ')
    await user.click(screen.getByRole('button', { name: zhSettings.saveSettings }))

    expect(await screen.findByText(zhSettings.systemNameRequired)).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()

    await user.clear(getInput(zhSettings.systemName))
    await user.type(getInput(zhSettings.systemName), '有效校名')
    expect(screen.queryByText(zhSettings.systemNameRequired)).toBeNull()
  })

  it('reset restores originalForm snapshot', async () => {
    seedRole('admin')
    const { postSpy } = installSettingsMocks()
    const user = userEvent.setup()

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))

    await user.clear(getInput(zhSettings.systemName))
    await user.type(getInput(zhSettings.systemName), '临时改名')
    await user.click(screen.getByRole('switch', { name: zhSettings.bingDailyImage }))
    expect(getInput(zhSettings.systemName).value).toBe('临时改名')

    await user.click(screen.getByRole('button', { name: zhCommon.reset }))
    expect(getInput(zhSettings.systemName).value).toBe('测试中学')
    expect(screen.getByRole('switch', { name: zhSettings.bingDailyImage })).toHaveAttribute('aria-checked', 'true')
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('upload dialog pre-fills current URL, discards cancelled edits on reopen, applies on confirm and clears logo', async () => {
    seedRole('admin')
    installSettingsMocks()
    const user = userEvent.setup()

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png'))

    await user.click(screen.getByRole('button', { name: zhSettings.uploadLogoLabel }))
    let dialog = await screen.findByRole('dialog', { name: zhSettings.uploadImageTitle })
    const urlInput = within(dialog).getByLabelText(zhSettings.imageUrlLabel) as HTMLInputElement
    expect(urlInput.value).toBe('https://example.com/logo.png')

    await user.clear(urlInput)
    await user.type(urlInput, 'https://example.com/cancelled.png')
    await user.click(within(dialog).getByRole('button', { name: zhCommon.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png')

    // Reopen: cancelled temp input is not retained.
    await user.click(screen.getByRole('button', { name: zhSettings.uploadLogoLabel }))
    dialog = await screen.findByRole('dialog', { name: zhSettings.uploadImageTitle })
    expect((within(dialog).getByLabelText(zhSettings.imageUrlLabel) as HTMLInputElement).value).toBe(
      'https://example.com/logo.png',
    )

    const urlInput2 = within(dialog).getByLabelText(zhSettings.imageUrlLabel)
    await user.clear(urlInput2)
    await user.type(urlInput2, 'https://example.com/confirmed.png')
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/confirmed.png')
    expect(toast.success).toHaveBeenCalledWith(zhSettings.imageAdded)

    await user.click(screen.getByRole('button', { name: zhSettings.clearLogo }))
    expect(getInput(zhSettings.systemLogo).value).toBe('')
  })

  it('warns when confirming upload with empty imageUrl and keeps dialog open', async () => {
    seedRole('admin')
    installSettingsMocks()
    const user = userEvent.setup()

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png'))

    await user.click(screen.getByRole('button', { name: zhSettings.uploadLogoLabel }))
    const dialog = await screen.findByRole('dialog', { name: zhSettings.uploadImageTitle })
    const urlInput = within(dialog).getByLabelText(zhSettings.imageUrlLabel)
    await user.clear(urlInput)
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith(zhSettings.imageUrlOrFileRequired)
    })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png')
  })

  it('reads selected image file as base64 Data URL via FileReader and assigns on confirm', async () => {
    seedRole('admin')
    installSettingsMocks()
    const user = userEvent.setup()

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png'))

    await user.click(screen.getByRole('button', { name: zhSettings.uploadLogoLabel }))
    const dialog = await screen.findByRole('dialog', { name: zhSettings.uploadImageTitle })
    const fileInput = within(dialog).getByLabelText(zhSettings.chooseImageFile)
    expect(fileInput).toHaveAttribute('type', 'file')

    const file = new File(['logo-bytes-123'], 'logo.png', { type: 'image/png' })
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } })
      await new Promise((resolve) => setTimeout(resolve, 60))
    })

    const urlInput = within(dialog).getByLabelText(zhSettings.imageUrlLabel) as HTMLInputElement
    expect(urlInput.value.startsWith('data:image/png;base64,')).toBe(true)
    expect(atob(urlInput.value.split(',')[1])).toBe('logo-bytes-123')

    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(getInput(zhSettings.systemLogo).value.startsWith('data:image/png;base64,')).toBe(true)
    expect(atob(getInput(zhSettings.systemLogo).value.split(',')[1])).toBe('logo-bytes-123')
  })

  it('rejects non-image MIME and files larger than 2 MiB inline without touching imageUrl', async () => {
    seedRole('admin')
    installSettingsMocks()
    const user = userEvent.setup()

    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()
    await waitFor(() => expect(getInput(zhSettings.systemLogo).value).toBe('https://example.com/logo.png'))

    await user.click(screen.getByRole('button', { name: zhSettings.uploadLogoLabel }))
    const dialog = await screen.findByRole('dialog', { name: zhSettings.uploadImageTitle })
    const fileInput = within(dialog).getByLabelText(zhSettings.chooseImageFile)
    const urlInput = within(dialog).getByLabelText(zhSettings.imageUrlLabel) as HTMLInputElement
    const initialValue = urlInput.value

    fireEvent.change(fileInput, { target: { files: [new File(['plain'], 'notes.txt', { type: 'text/plain' })] } })
    await waitFor(() => expect(within(dialog).getByRole('alert')).toBeInTheDocument())
    expect(within(dialog).getByRole('alert').textContent).toBe(zhSettings.imageTypeInvalid)
    expect(urlInput.value).toBe(initialValue)

    const bigFile = new File([new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1)], 'huge.png', { type: 'image/png' })
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [bigFile] } })
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    expect(within(dialog).getByRole('alert').textContent).toContain('2 MB')
    expect(urlInput.value).toBe(initialValue)
  })

  it('Bing switch disables custom background controls and preview background follows /bing-background and manual refresh', async () => {
    seedRole('admin')
    const { getSpy, state } = installSettingsMocks(makeSettingRows({ use_bing_background: 'true' }))
    renderWithProviders(<SettingsPage />, { route: '/settings' })
    await flushAsync()

    await waitFor(() => expect(getInput(zhSettings.systemName).value).toBe('测试中学'))
    await waitFor(() => {
      expect(screen.getByTestId('login-preview').style.backgroundImage).toContain('bing-day.jpg')
    })
    expect(getSpy).toHaveBeenCalledWith('/bing-background')
    expect(getInput(zhSettings.loginBackground)).toBeDisabled()
    expect(screen.getByRole('button', { name: zhSettings.uploadBackgroundLabel })).toBeDisabled()
    expect(screen.getByText(zhSettings.bingOverrideTip)).toBeInTheDocument()
    expect(screen.queryByAltText(zhSettings.loginBackground)).toBeNull()

    // Manual refresh picks up a changed daily Bing image URL.
    state.bingUrl = 'https://www.bing.com/bing-refreshed.jpg'
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: zhSettings.refreshBingPreview }))
    await waitFor(() => {
      expect(screen.getByTestId('login-preview').style.backgroundImage).toContain('bing-refreshed.jpg')
    })

    // Turning Bing off enables custom background input/upload and uses login_background in preview.
    await user.click(screen.getByRole('switch', { name: zhSettings.bingDailyImage }))
    expect(getInput(zhSettings.loginBackground)).toBeEnabled()
    expect(screen.getByRole('button', { name: zhSettings.uploadBackgroundLabel })).toBeEnabled()
    expect(screen.queryByText(zhSettings.bingOverrideTip)).toBeNull()
    expect(screen.getByAltText(zhSettings.loginBackground)).toHaveAttribute(
      'src',
      'https://example.com/bg.jpg',
    )
    expect(screen.getByTestId('login-preview').style.backgroundImage).toContain(
      'https://example.com/bg.jpg',
    )
  })

  it('renders English UI labels under en-US', async () => {
    seedRole('admin')
    installSettingsMocks()
    renderWithProviders(<SettingsPage />, { route: '/settings', locale: 'en-US' })
    await flushAsync()

    expect(await screen.findByRole('heading', { name: enSettings.pageTitle })).toBeInTheDocument()
    await waitFor(() => expect(getInput(enSettings.systemName).value).toBe('测试中学'))
    expect(getInput(enSettings.systemIntro)).toBeInTheDocument()
    expect(getInput(enSettings.systemLogo)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: enSettings.saveSettings })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: enCommon.reset })).toBeInTheDocument()
  })
})
