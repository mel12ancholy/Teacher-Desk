import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  getBingBackground,
  getCurrentUser,
  getErrorDetail,
  getPublicSettings,
  updateProfile,
} from './api'

describe('auth/api', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('getCurrentUser calls GET /auth/me and returns unwrapped payload', async () => {
    const user = { id: 1, username: 'admin', real_name: 'Admin', role: 'admin' }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(user as never)
    await expect(getCurrentUser()).resolves.toEqual(user)
    expect(spy).toHaveBeenCalledWith('/auth/me')
  })

  it('updateProfile sends PUT /auth/profile with exact profile payload', async () => {
    const updated = { id: 1, username: 'admin', real_name: 'New', phone: '138', role: 'admin' }
    const spy = vi.spyOn(apiClient, 'put').mockResolvedValue(updated as never)
    const payload = { real_name: 'New', phone: '138' }
    await expect(updateProfile(payload)).resolves.toEqual(updated)
    expect(spy).toHaveBeenCalledWith('/auth/profile', payload)
  })

  it('updateProfile sends password payload keys unchanged', async () => {
    const spy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 1 } as never)
    const payload = { old_password: 'old123', new_password: 'new123' }
    await updateProfile(payload)
    expect(spy).toHaveBeenCalledWith('/auth/profile', payload)
  })

  it('getPublicSettings calls GET /settings/public', async () => {
    const settings = { system_name: 'DD', use_bing_background: true }
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue(settings as never)
    await expect(getPublicSettings()).resolves.toEqual(settings)
    expect(spy).toHaveBeenCalledWith('/settings/public')
  })

  it('getBingBackground calls GET /bing-background', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue({ url: 'https://example.com/a.jpg' } as never)
    await expect(getBingBackground()).resolves.toEqual({ url: 'https://example.com/a.jpg' })
    expect(spy).toHaveBeenCalledWith('/bing-background')
  })

  it('propagates original Axios-like 400 rejection untouched', async () => {
    const err = { response: { status: 400, data: { detail: '旧密码错误' } } }
    vi.spyOn(apiClient, 'put').mockRejectedValue(err)
    await expect(updateProfile({ new_password: 'abcdef' })).rejects.toBe(err)
  })

  it('getErrorDetail returns only non-empty string response detail and null for network/timeout errors', () => {
    expect(getErrorDetail({ response: { data: { detail: 'Incorrect username or password' } } })).toBe(
      'Incorrect username or password',
    )
    expect(getErrorDetail(new Error('Network Error'))).toBeNull()
    expect(getErrorDetail(new Error('network down'))).toBeNull()
    expect(getErrorDetail(new Error('timeout of 10000ms exceeded'))).toBeNull()
    expect(getErrorDetail({ response: { data: { detail: [{ msg: 'required' }] } } })).toBeNull()
    expect(getErrorDetail({ response: { data: { detail: '   ' } } })).toBeNull()
    expect(getErrorDetail({ response: { status: 500, data: {} } })).toBeNull()
    expect(getErrorDetail(null)).toBeNull()
  })
})
