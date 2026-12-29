import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import { batchUpdateSettings, extractErrorDetail, getAllSettings, getBingBackground, getPublicSettings } from './api'

describe('settings api serialization', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('calls /settings/all, /settings/public and /bing-background with unwrapped results', async () => {
    const rows = [{ id: 1, setting_key: 'system_name', setting_value: '学校' }]
    const pub = { system_name: '学校', use_bing_background: true }
    const bing = { url: 'https://www.bing.com/img.jpg' }
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce(rows as never)
      .mockResolvedValueOnce(pub as never)
      .mockResolvedValueOnce(bing as never)

    await expect(getAllSettings()).resolves.toEqual(rows)
    expect(get).toHaveBeenNthCalledWith(1, '/settings/all')

    await expect(getPublicSettings()).resolves.toEqual(pub)
    expect(get).toHaveBeenNthCalledWith(2, '/settings/public')

    await expect(getBingBackground()).resolves.toEqual(bing)
    expect(get).toHaveBeenNthCalledWith(3, '/bing-background')
  })

  it('posts batch update dictionary to /settings/batch-update', async () => {
    const payload = {
      system_name: '新校名',
      system_intro: '简介',
      system_logo: 'data:image/png;base64,aaa',
      login_background: 'https://example.com/bg.jpg',
      copyright: '© 2026',
      use_bing_background: 'true',
    }
    const post = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValue({ message: '成功更新 6 个设置项', updated: Object.keys(payload) } as never)

    await expect(batchUpdateSettings(payload)).resolves.toEqual({
      message: '成功更新 6 个设置项',
      updated: Object.keys(payload),
    })
    expect(post).toHaveBeenCalledWith('/settings/batch-update', payload)
  })

  it('extracts backend detail string with fallback', () => {
    expect(extractErrorDetail({ response: { data: { detail: '只有管理员可以修改设置' } } }, 'fb')).toBe(
      '只有管理员可以修改设置',
    )
    expect(extractErrorDetail({ response: { status: 500 } }, 'fb')).toBe('fb')
  })
})
