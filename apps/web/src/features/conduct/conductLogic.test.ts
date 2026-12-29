import { describe, expect, it } from 'vitest'
import {
  buildConductDetailsUrl,
  buildConductScoresUrl,
  formatScore,
  normalizeRecordTime,
  parsePositiveIntParam,
  readInitialDetailQuery,
  readInitialScoreQuery,
  scoreTone,
  toDateTimeLocalValue,
  validateConductDetailForm,
} from './conductLogic'

describe('conductLogic', () => {
  it('formats signed scores and score tone classes', () => {
    expect(formatScore(5)).toBe('+5')
    expect(formatScore(-3)).toBe('-3')
    expect(formatScore(0)).toBe('0')
    expect(scoreTone(1)).toBe('positive')
    expect(scoreTone(-1)).toBe('negative')
    expect(scoreTone(0)).toBe('zero')
  })

  it('validates score required/integer, record_time required/valid and remark length', () => {
    expect(validateConductDetailForm({ score: 0, record_time: '2026-12-29T10:00', remark: '' })).toEqual({})
    expect(validateConductDetailForm({ score: -5, record_time: '2026-12-29T10:00:00', remark: '表现好' })).toEqual({})
    expect(validateConductDetailForm({ score: 5, record_time: '2026-12-29T10:00', remark: 'x'.repeat(200) })).toEqual({})

    expect(validateConductDetailForm({ score: null, record_time: '2026-12-29T10:00', remark: '' }).score).toBe('errorScoreRequired')
    expect(validateConductDetailForm({ score: 1.5, record_time: '2026-12-29T10:00', remark: '' }).score).toBe('errorScoreInteger')
    expect(validateConductDetailForm({ score: NaN, record_time: '2026-12-29T10:00', remark: '' }).score).toBe('errorScoreInteger')

    expect(validateConductDetailForm({ score: 1, record_time: '', remark: '' }).record_time).toBe('errorTimeRequired')
    expect(validateConductDetailForm({ score: 1, record_time: 'not-a-date', remark: '' }).record_time).toBe('errorTimeInvalid')
    expect(validateConductDetailForm({ score: 1, record_time: '2026-12-29T10:00', remark: 'x'.repeat(201) }).remark).toBe('errorRemarkTooLong')
  })

  it('normalizes record_time values for datetime-local inputs and backend payload', () => {
    expect(normalizeRecordTime('2026-12-29T10:05')).toBe('2026-12-29T10:05:00')
    expect(normalizeRecordTime('2026-12-29T10:05:33.456')).toBe('2026-12-29T10:05:33')
    expect(toDateTimeLocalValue('2026-12-29T10:05:33')).toBe('2026-12-29T10:05')
    expect(toDateTimeLocalValue('')).toBe('')
    expect(toDateTimeLocalValue(null)).toBe('')
  })

  it('parses positive integer params strictly', () => {
    expect(parsePositiveIntParam('3')).toBe(3)
    expect(parsePositiveIntParam(' 12 ')).toBe(12)
    for (const bad of ['0', '-1', '2.5', 'abc', '', '1e2', null]) {
      expect(parsePositiveIntParam(bad)).toBeNull()
    }
  })

  it('reads detail query params with term_id primary and semester alias fallback', () => {
    const sp1 = new URLSearchParams('class_id=2&term_id=4&student_id=9&order=asc')
    expect(readInitialDetailQuery(sp1)).toEqual({
      class_id: 2,
      term_id: 4,
      student_id: 9,
      order: 'asc',
    })

    const sp2 = new URLSearchParams('semester=7&term_id=bad&order=invalid')
    expect(readInitialDetailQuery(sp2)).toEqual({
      class_id: null,
      term_id: 7,
      student_id: null,
      order: 'desc',
    })
  })

  it('reads score query params for class_id, term_id and optional sort_by/order', () => {
    const sp = new URLSearchParams('class_id=5&term_id=6&sort_by=score&order=desc')
    expect(readInitialScoreQuery(sp)).toEqual({
      class_id: 5,
      term_id: 6,
      sort_by: 'score',
      order: 'desc',
    })
    expect(readInitialScoreQuery(new URLSearchParams('sort_by=x&order=y'))).toEqual({
      class_id: null,
      term_id: null,
      sort_by: 'name',
      order: 'asc',
    })
  })

  it('builds cross-page URLs preserving non-null query params in deterministic order', () => {
    expect(
      buildConductDetailsUrl({ class_id: 2, term_id: 4, student_id: 9 }),
    ).toBe('/conduct-details?class_id=2&term_id=4&student_id=9')
    expect(
      buildConductDetailsUrl({ class_id: 2, term_id: 4 }),
    ).toBe('/conduct-details?class_id=2&term_id=4')
    expect(
      buildConductDetailsUrl({ class_id: null, term_id: 4, student_id: null, order: 'desc' }),
    ).toBe('/conduct-details?term_id=4&order=desc')
    expect(buildConductScoresUrl({ class_id: 2, term_id: 4 })).toBe('/conduct-scores?class_id=2&term_id=4')
    expect(buildConductScoresUrl({ class_id: null, term_id: null })).toBe('/conduct-scores')
  })
})
