import type { SystemSettingRow } from './api'

export const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024

export interface SettingsFormValues {
  system_name: string
  system_intro: string
  system_logo: string
  login_background: string
  copyright: string
  use_bing_background: boolean
}

export const DEFAULT_SETTINGS_FORM: SettingsFormValues = {
  system_name: 'DD-CLASS 班级管理系统',
  system_intro: '一个现代化的班级管理系统',
  system_logo: '',
  login_background: '',
  copyright: '© 2024 DD-CLASS',
  use_bing_background: true,
}

export type ImageFileValidation =
  | { ok: true }
  | { ok: false; reason: 'type' | 'size' }

export function validateImageFile(
  file: File,
  maxBytes: number = MAX_IMAGE_SIZE_BYTES,
): ImageFileValidation {
  const mime = (file.type || '').toLowerCase()
  if (!mime.startsWith('image/')) {
    return { ok: false, reason: 'type' }
  }
  if (file.size > maxBytes) {
    return { ok: false, reason: 'size' }
  }
  return { ok: true }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Unexpected FileReader result type'))
      }
    }
    reader.onerror = () => {
      reject(reader.error ?? new Error('Failed to read image file'))
    }
    reader.readAsDataURL(file)
  })
}

export function parseUseBingSetting(value: unknown, fallback = true): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true' || normalized === '1') return true
    if (normalized === 'false' || normalized === '0') return false
  }
  return fallback
}

export function settingsRowsToForm(rows: readonly SystemSettingRow[]): SettingsFormValues {
  const map = new Map<string, string | null>()
  for (const row of rows ?? []) {
    if (row && typeof row.setting_key === 'string') {
      map.set(row.setting_key, row.setting_value)
    }
  }

  const name = map.get('system_name')
  const intro = map.get('system_intro')
  const logo = map.get('system_logo')
  const background = map.get('login_background')
  const copyright = map.get('copyright')

  return {
    system_name:
      typeof name === 'string' && name.trim() !== '' ? name : DEFAULT_SETTINGS_FORM.system_name,
    system_intro:
      typeof intro === 'string' && intro.trim() !== '' ? intro : DEFAULT_SETTINGS_FORM.system_intro,
    system_logo: typeof logo === 'string' ? logo : DEFAULT_SETTINGS_FORM.system_logo,
    login_background:
      typeof background === 'string' ? background : DEFAULT_SETTINGS_FORM.login_background,
    copyright:
      typeof copyright === 'string' && copyright !== ''
        ? copyright
        : DEFAULT_SETTINGS_FORM.copyright,
    use_bing_background: map.has('use_bing_background')
      ? parseUseBingSetting(
          map.get('use_bing_background'),
          DEFAULT_SETTINGS_FORM.use_bing_background,
        )
      : DEFAULT_SETTINGS_FORM.use_bing_background,
  }
}

/**
 * Serializes all six public settings for POST /settings/batch-update.
 * use_bing_background is sent as 'true'/'false' strings because SystemSetting.setting_value is
 * a VARCHAR column: passing a raw boolean gets stored by SQLite as '1'/'0', which breaks the
 * backend's public endpoint parsing (`.lower() == 'true'`).
 */
export function toBatchSettingsPayload(
  form: SettingsFormValues,
): Record<string, string> {
  return {
    system_name: form.system_name,
    system_intro: form.system_intro,
    system_logo: form.system_logo,
    login_background: form.login_background,
    copyright: form.copyright,
    use_bing_background: form.use_bing_background ? 'true' : 'false',
  }
}
