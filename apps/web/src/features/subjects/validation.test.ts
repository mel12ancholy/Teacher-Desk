import { describe, expect, it } from 'vitest'
import { ACTIVE_TEACHER_STATUS, COMMON_EXAM_TYPES, examTypeDisplayLabel } from './constants'
import { validateClassSubjectForm, validateSubjectForm } from './validation'

describe('subjects validation and protocol constants', () => {
  it('validates standard subject name and full_score bounds 1..300', () => {
    expect(validateSubjectForm({ name: ' 数学 ', full_score: 100 })).toEqual({ valid: true })
    expect(validateSubjectForm({ name: '   ', full_score: 100 })).toEqual({
      valid: false,
      field: 'name',
    })
    expect(validateSubjectForm({ name: '数学', full_score: null })).toEqual({
      valid: false,
      field: 'full_score',
    })
    expect(validateSubjectForm({ name: '数学', full_score: 0 })).toEqual({
      valid: false,
      field: 'full_score',
    })
    expect(validateSubjectForm({ name: '数学', full_score: 301 })).toEqual({
      valid: false,
      field: 'full_score',
    })
  })

  it('enforces subject selection and no teacher while not teaching', () => {
    expect(
      validateClassSubjectForm({
        subject_id: null,
        teacher_id: null,
        is_teaching: true,
      }),
    ).toEqual({ valid: false, reason: 'subjectRequired' })

    expect(
      validateClassSubjectForm({
        subject_id: 1,
        teacher_id: null,
        is_teaching: true,
      }),
    ).toEqual({ valid: false, reason: 'teacherRequiredWhenTeaching' })

    expect(
      validateClassSubjectForm({
        subject_id: 1,
        teacher_id: 8,
        is_teaching: false,
      }),
    ).toEqual({ valid: false, reason: 'teacherWhenNotTeaching' })

    expect(
      validateClassSubjectForm({
        subject_id: 1,
        teacher_id: 8,
        is_teaching: true,
      }),
    ).toEqual({ valid: true })

    expect(
      validateClassSubjectForm({
        subject_id: 1,
        teacher_id: null,
        is_teaching: false,
      }),
    ).toEqual({ valid: true })
  })

  it('keeps exact backend exam type protocol values and active employment protocol string', () => {
    expect([...COMMON_EXAM_TYPES]).toEqual(['期中考试', '期末考试', '月考', '测验', '模拟考试'])
    expect(ACTIVE_TEACHER_STATUS).toBe('在职')

    const labels: Record<string, string> = { examTypeFinal: 'Final exam' }
    const t = (key: string) => labels[key] ?? key
    expect(examTypeDisplayLabel('期末考试', t)).toBe('Final exam')
    expect(examTypeDisplayLabel('自定义竞赛', t)).toBe('自定义竞赛')
  })
})
