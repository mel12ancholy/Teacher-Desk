import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS_FORM,
  MAX_IMAGE_SIZE_BYTES,
  parseUseBingSetting,
  readFileAsDataUrl,
  settingsRowsToForm,
  toBatchSettingsPayload,
  validateImageFile,
} from './validation'

describe('settings validation, base64 and serialization helpers', () => {
  it('accepts image mime types at or below max size and rejects non-images and oversize files', () => {
    const okFile = new File(['abc'], 'logo.png', { type: 'image/png' })
    expect(validateImageFile(okFile)).toEqual({ ok: true })
    expect(validateImageFile(new File(['abc'], 'logo.svg', { type: 'image/svg+xml' }))).toEqual({ ok: true })

    expect(validateImageFile(new File(['plain'], 'notes.txt', { type: 'text/plain' }))).toEqual({
      ok: false,
      reason: 'type',
    })
    expect(validateImageFile(new File(['x'], 'noext', { type: '' }))).toEqual({
      ok: false,
      reason: 'type',
    })

    const exactLimit = new File(['x'], 'limit.png', { type: 'image/png' })
    expect(validateImageFile(exactLimit, exactLimit.size)).toEqual({ ok: true })
    expect(validateImageFile(exactLimit, exactLimit.size - 1)).toEqual({
      ok: false,
      reason: 'size',
    })
    expect(MAX_IMAGE_SIZE_BYTES).toBe(2 * 1024 * 1024)
  })

  it('reads image File into base64 Data URL via FileReader', async () => {
    const file = new File(['hello-logo'], 'logo.txt-png', { type: 'image/png' })
    const dataUrl = await readFileAsDataUrl(file)
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true)
    const decoded = atob(dataUrl.split(',')[1])
    expect(decoded).toBe('hello-logo')
  })

  it('serializes use_bing_background as true/false strings for String DB column', () => {
    const onPayload = toBatchSettingsPayload({ ...DEFAULT_SETTINGS_FORM, use_bing_background: true })
    const offPayload = toBatchSettingsPayload({ ...DEFAULT_SETTINGS_FORM, use_bing_background: false })

    expect(onPayload.use_bing_background).toBe('true')
    expect(offPayload.use_bing_background).toBe('false')
    expect(Object.keys(onPayload).sort()).toEqual(
      ['copyright', 'login_background', 'system_intro', 'system_logo', 'system_name', 'use_bing_background'].sort(),
    )
  })

  it('parses string and boolean bing values safely', () => {
    expect(parseUseBingSetting('true')).toBe(true)
    expect(parseUseBingSetting('TRUE')).toBe(true)
    expect(parseUseBingSetting('false', true)).toBe(false)
    expect(parseUseBingSetting('1')).toBe(true)
    expect(parseUseBingSetting('0')).toBe(false)
    expect(parseUseBingSetting(true)).toBe(true)
    expect(parseUseBingSetting(false)).toBe(false)
    expect(parseUseBingSetting('unknown', false)).toBe(false)
    expect(parseUseBingSetting(undefined, true)).toBe(true)
  })

  it('maps SystemSettingResponse rows to form defaults and preserves empty logo/background', () => {
    const form = settingsRowsToForm([
      { id: 1, setting_key: 'system_name', setting_value: '明德中学', description: null },
      { id: 2, setting_key: 'system_intro', setting_value: '', description: null },
      { id: 3, setting_key: 'system_logo', setting_value: '', description: null },
      { id: 4, setting_key: 'login_background', setting_value: null, description: null },
      { id: 5, setting_key: 'use_bing_background', setting_value: 'false', description: null },
    ])
    expect(form.system_name).toBe('明德中学')
    expect(form.system_intro).toBe(DEFAULT_SETTINGS_FORM.system_intro)
    expect(form.system_logo).toBe('')
    expect(form.login_background).toBe('')
    expect(form.use_bing_background).toBe(false)
    expect(form.copyright).toBe(DEFAULT_SETTINGS_FORM.copyright)

    expect(settingsRowsToForm([])).toEqual(DEFAULT_SETTINGS_FORM)
  })
})
