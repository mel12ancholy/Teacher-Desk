import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildBatchUpdatePayload } from './batchEdit'
import { validateStudentForm } from './validation'
import {
  STUDENT_SEARCHES_STORAGE_KEY,
  readSavedSearches,
  writeSavedSearches,
} from './savedSearches'

describe('buildBatchUpdatePayload', () => {
  it('includes only non-empty selected fields (legacy rules)', () => {
    expect(
      buildBatchUpdatePayload({ class_id: 3, phone: '138', parent_phone: '', address: '' }),
    ).toEqual({ class_id: 3, phone: '138' })
  })

  it('includes whitespace-only strings (only empty string is omitted) and omits null class_id', () => {
    expect(
      buildBatchUpdatePayload({ class_id: null, phone: '', parent_phone: ' ', address: 'addr' }),
    ).toEqual({ parent_phone: ' ', address: 'addr' })
  })

  it('returns empty object when nothing selected for update', () => {
    expect(
      buildBatchUpdatePayload({ class_id: null, phone: '', parent_phone: '', address: '' }),
    ).toEqual({})
  })
})

describe('validateStudentForm', () => {
  it('passes valid create form', () => {
    expect(validateStudentForm({ name: '张三', student_no: '001', class_id: 1 })).toEqual({})
  })

  it('requires trimmed name, student_no and class_id with legacy error keys', () => {
    expect(validateStudentForm({ name: '', student_no: '', class_id: null })).toEqual({
      name: 'nameRequired',
      student_no: 'studentNoRequired',
      class_id: 'classRequired',
    })
    expect(validateStudentForm({ name: '   ', student_no: ' ', class_id: null })).toEqual({
      name: 'nameRequired',
      student_no: 'studentNoRequired',
      class_id: 'classRequired',
    })
  })
})

describe('savedSearches localStorage persistence', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('uses exact legacy key studentSearches and preserves data shape', () => {
    const list = [
      {
        name: '一班男生',
        filters: { class_id: 1, name: '', student_no: '', gender: 'male', phone: '' },
        timestamp: 1767000000000,
      },
    ]
    writeSavedSearches(list)
    expect(localStorage.getItem('studentSearches')).toBe(JSON.stringify(list))
    expect(STUDENT_SEARCHES_STORAGE_KEY).toBe('studentSearches')
    expect(readSavedSearches()).toEqual(list)
  })

  it('returns [] for missing or corrupted localStorage JSON without throwing', () => {
    expect(readSavedSearches()).toEqual([])
    localStorage.setItem('studentSearches', '{bad json')
    expect(readSavedSearches()).toEqual([])
    localStorage.setItem('studentSearches', '{"not":"array"}')
    expect(readSavedSearches()).toEqual([])
  })
})
