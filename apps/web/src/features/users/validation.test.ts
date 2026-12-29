import { describe, expect, it } from 'vitest'
import { validateUserForm } from './validation'

describe('validateUserForm', () => {
  const validCreate = {
    username: 'newteacher',
    password: 'pass123',
    real_name: '新老师',
    role: 'teacher',
  }

  it('requires username, password, real_name on create', () => {
    const errors = validateUserForm({ username: '', password: '', real_name: '  ', role: 'teacher' }, false)
    expect(errors.username).toBe('usernameRequired')
    expect(errors.password).toBe('passwordRequired')
    expect(errors.real_name).toBe('realNameRequired')
  })

  it('accepts valid create form with default teacher role', () => {
    expect(validateUserForm(validCreate, false)).toEqual({})
  })

  it('edit mode allows blank password but validates min 6 when non-empty', () => {
    expect(validateUserForm({ ...validCreate, password: '' }, true)).toEqual({})
    expect(validateUserForm({ ...validCreate, password: '123' }, true).password).toBe('passwordTooShort')
    expect(validateUserForm({ ...validCreate, password: '123456' }, true)).toEqual({})
  })

  it('create mode allows non-empty short password without min-length block (matches legacy create rules)', () => {
    expect(validateUserForm({ ...validCreate, password: '123' }, false)).toEqual({})
  })
})
