import { describe, expect, it } from 'vitest'
import { validateSemesterForm } from './validation'

describe('semester form validation', () => {
  it('requires trimmed name and integer year in 2020..2030', () => {
    expect(validateSemesterForm({ name: '2026-1', year: 2026 })).toEqual({ valid: true })
    expect(validateSemesterForm({ name: '   ', year: 2026 })).toEqual({ valid: false, field: 'name' })
    expect(validateSemesterForm({ name: '2026-1', year: null })).toEqual({ valid: false, field: 'year' })
    expect(validateSemesterForm({ name: '2026-1', year: 2026.5 })).toEqual({ valid: false, field: 'year' })
    expect(validateSemesterForm({ name: '2026-1', year: 2019 })).toEqual({ valid: false, field: 'year' })
    expect(validateSemesterForm({ name: '2026-1', year: 2031 })).toEqual({ valid: false, field: 'year' })
  })
})
