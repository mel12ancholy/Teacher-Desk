import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  createUser,
  deleteUser,
  getUser,
  listClasses,
  listUsers,
  resetUserPassword,
  updateUser,
} from './api'
import { copyText } from './utils'

const ORIGINAL_CLIPBOARD_DESCRIPTOR = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
const ORIGINAL_EXEC_COMMAND_DESCRIPTOR = Object.getOwnPropertyDescriptor(document, 'execCommand')

function restoreOwnProperty(target: object, key: string, descriptor: PropertyDescriptor | undefined) {
  if (descriptor) {
    Object.defineProperty(target, key, descriptor)
  } else {
    Reflect.deleteProperty(target, key)
  }
}

describe('users/api', () => {
  afterEach(() => {
    restoreOwnProperty(navigator, 'clipboard', ORIGINAL_CLIPBOARD_DESCRIPTOR)
    restoreOwnProperty(document, 'execCommand', ORIGINAL_EXEC_COMMAND_DESCRIPTOR)
    vi.restoreAllMocks()
  })

  it('listUsers without params calls GET /users and with params passes params object', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    await listUsers()
    expect(spy).toHaveBeenLastCalledWith('/users')
    await listUsers({ role: 'teacher', class_id: 2 })
    expect(spy).toHaveBeenLastCalledWith('/users', { params: { role: 'teacher', class_id: 2 } })
  })

  it('getUser, createUser, updateUser, deleteUser use exact REST paths and bodies', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ id: 3 } as never)
    await getUser(3)
    expect(getSpy).toHaveBeenCalledWith('/users/3')

    const createPayload = { username: 'u1', password: 'secret1', real_name: '用户一', role: 'teacher', class_id: 1 }
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 9 } as never)
    await createUser(createPayload)
    expect(postSpy).toHaveBeenCalledWith('/users', createPayload)

    const updatePayload = { real_name: '用户二', role: 'class_teacher', class_id: 2, is_active: false }
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 3 } as never)
    await updateUser(3, updatePayload)
    expect(putSpy).toHaveBeenCalledWith('/users/3', updatePayload)

    const delSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' } as never)
    await deleteUser(3)
    expect(delSpy).toHaveBeenCalledWith('/users/3')
  })

  it('resetUserPassword sends PUT /users/:id/reset-password and returns new_password payload', async () => {
    const res = { message: '密码已重置', new_password: 'A8bC9dE2fG' }
    const spy = vi.spyOn(apiClient, 'put').mockResolvedValue(res as never)
    await expect(resetUserPassword(12)).resolves.toEqual(res)
    expect(spy).toHaveBeenCalledWith('/users/12/reset-password')
  })

  it('listClasses calls GET /classes', async () => {
    const spy = vi.spyOn(apiClient, 'get').mockResolvedValue([{ id: 1, name: '七1班' }] as never)
    await expect(listClasses()).resolves.toEqual([{ id: 1, name: '七1班' }])
    expect(spy).toHaveBeenCalledWith('/classes')
  })

  it('propagates 400/403 rejection untouched', async () => {
    const err = { response: { status: 403, data: { detail: '只有管理员可以重置密码' } } }
    vi.spyOn(apiClient, 'put').mockRejectedValue(err)
    await expect(resetUserPassword(5)).rejects.toBe(err)
  })

  it('copyText prefers navigator.clipboard and falls back to execCommand when unavailable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await expect(copyText('A8bC9dE2fG')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('A8bC9dE2fG')

    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    const execSpy = vi.fn().mockReturnValue(true)
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execSpy })
    await expect(copyText('fallback-pass')).resolves.toBe(true)
    expect(execSpy).toHaveBeenCalledWith('copy')
  })
})
