import { describe, expect, it } from 'vitest'
import {
  buildAnalysisSearchParams,
  buildAnalysisUrl,
  buildBatchConditionParams,
  buildBatchImportPayload,
  buildCreateScorePayload,
  buildExportParams,
  buildGradeAverageItems,
  buildInitialScoreFormValues,
  buildScoreListParams,
  buildUpdateScorePayload,
  calculatePageStatistics,
  canSubmitBatchDelete,
  enrichScoreNames,
  examTypeDisplayLabel,
  filterScoreRelatedSubjectOptions,
  findLatestExamForSubject,
  findSessionFullScore,
  getScoreBadgeVariant,
  hasNegativeGradeAverage,
  normalizeGradeSubjectRows,
  pickGradeAverageForSubject,
  resolveEffectiveFullScore,
  validateScoreForm,
  validateScoreValue,
} from './logic'
import { extractErrorDetail } from './errorDetail'
import { COMMON_EXAM_TYPES, DEFAULT_EXAM_TYPE } from './constants'
import type { ScoreRecord, StudentItem } from './types'

const subjects = [
  { id: 1, name: '语文', full_score: 100 },
  { id: 2, name: '数学', full_score: 120 },
  { id: 3, name: '物理', full_score: null },
]

const examTypeFullScores = [
  { id: 10, subject_id: 1, exam_type: '模拟考试', full_score: 150 },
  { id: 11, subject_id: 2, exam_type: '期末考试', full_score: 100 },
]

const baseFilters = {
  classId: null as number | null,
  subjectId: null as number | null,
  semester: '',
  examType: '',
  studentId: null as number | null,
  examDate: '',
}

function scoreRow(partial: Partial<ScoreRecord>): ScoreRecord {
  return {
    id: 1,
    student_id: 1,
    subject_id: 1,
    class_id: 1,
    score: 80,
    exam_type: '期中考试',
    exam_date: '2026-10-01',
    semester: '2026-1',
    ...partial,
  }
}

describe('scores pure logic: full score priority & validation boundaries', () => {
  it('resolves full score priority: session instance > exam type > subject default > 100', () => {
    // Subject default
    expect(
      resolveEffectiveFullScore({ subjectId: 2, examType: '期中考试', subjects, examTypeFullScores }),
    ).toBe(120)
    // Exam type overrides subject default
    expect(
      resolveEffectiveFullScore({ subjectId: 1, examType: '模拟考试', subjects, examTypeFullScores }),
    ).toBe(150)
    // Session instance overrides exam type default
    expect(
      resolveEffectiveFullScore({
        subjectId: 1,
        examType: '模拟考试',
        subjects,
        examTypeFullScores,
        sessionFullScore: 160,
      }),
    ).toBe(160)
    // Fallback 100 when subject.full_score missing/null and no type config
    expect(
      resolveEffectiveFullScore({ subjectId: 3, examType: '月考', subjects, examTypeFullScores }),
    ).toBe(100)
    expect(
      resolveEffectiveFullScore({ subjectId: null, examType: null, subjects, examTypeFullScores }),
    ).toBe(100)
  })

  it('finds session full score from backend-resolved rows matching class/subject/type/date(YYYY-MM-DD)', () => {
    const rows = [
      scoreRow({ id: 1, class_id: 1, subject_id: 2, exam_type: '模拟考试', exam_date: '2026-11-01', full_score: 160 }),
      scoreRow({ id: 2, class_id: 1, subject_id: 2, exam_type: '模拟考试', exam_date: '2026-12-01', full_score: 140 }),
    ]
    expect(
      findSessionFullScore(rows, {
        classId: 1,
        subjectId: 2,
        examType: '模拟考试',
        examDate: '2026-11-01T00:00:00',
      }),
    ).toBe(160)
    expect(
      findSessionFullScore(rows, {
        classId: 2,
        subjectId: 2,
        examType: '模拟考试',
        examDate: '2026-11-01',
      }),
    ).toBeNull()
    expect(findSessionFullScore(rows, { classId: 1, subjectId: 2, examType: '模拟考试', examDate: '' })).toBeNull()
  })

  it('validates score value at 0 / full score / over / negative / decimal boundaries', () => {
    expect(validateScoreValue(null, 100)).toBe('scoreRequired')
    expect(validateScoreValue(0, 100)).toBeNull()
    expect(validateScoreValue(100, 100)).toBeNull()
    expect(validateScoreValue(100.01, 100)).toBe('scoreRangeError')
    expect(validateScoreValue(101, 100)).toBe('scoreRangeError')
    expect(validateScoreValue(-0.5, 100)).toBe('scoreRangeError')
    expect(validateScoreValue(-1, 100)).toBe('scoreRangeError')
    expect(validateScoreValue(88.5, 100)).toBeNull()
    expect(validateScoreValue(88.25, 100)).toBeNull()
    expect(validateScoreValue(Number.NaN, 100)).toBe('scoreRangeError')
    expect(validateScoreValue(Number.POSITIVE_INFINITY, 100)).toBe('scoreRangeError')
    expect(validateScoreValue(120, 120)).toBeNull()
    expect(validateScoreValue(120.5, 120)).toBe('scoreRangeError')
    expect(validateScoreValue(150, 150)).toBeNull()
  })

  it('validateScoreForm returns field error keys for required fields and range', () => {
    const empty = buildInitialScoreFormValues({
      isEdit: false,
      editingRow: null,
      defaultClassId: 3,
      classes: [{ id: 3, name: '高一(3)班' }],
      semesters: [{ id: 1, name: '2026-2', year: 2026 }],
    })
    expect(empty).toEqual({
      student_id: null,
      subject_id: null,
      class_id: 3,
      score: 0,
      exam_type: '期中考试',
      exam_date: '',
      semester: '2026-2',
    })
    const errors = validateScoreForm(empty, 100)
    expect(errors.student_id).toBe('studentRequired')
    expect(errors.subject_id).toBe('subjectRequired')
    expect(errors.semester).toBeUndefined()
    expect(errors.score).toBeUndefined()

    expect(validateScoreForm({ ...empty, score: null }, 100).score).toBe('scoreRequired')
    expect(validateScoreForm({ ...empty, semester: '' }, 100).semester).toBe('semesterRequired')
  })

  it('builds create/update payloads matching legacy field rules (class_id from student)', () => {
    const students: StudentItem[] = [
      { id: 10, name: '张三', student_no: '001', class_id: 2, class_name: '二班' },
    ]
    const values = {
      student_id: 10,
      subject_id: 5,
      class_id: 99,
      score: 95.5,
      exam_type: '月考',
      exam_date: '2026-10-20',
      semester: '2026-2',
    }
    expect(buildCreateScorePayload(values, students)).toEqual({
      student_id: 10,
      subject_id: 5,
      class_id: 2,
      score: 95.5,
      exam_type: '月考',
      exam_date: '2026-10-20',
      semester: '2026-2',
    })
    expect(buildCreateScorePayload({ ...values, exam_date: '' }, students).exam_date).toBeNull()

    expect(buildUpdateScorePayload(values)).toEqual({
      subject_id: 5,
      score: 95.5,
      exam_type: '月考',
      exam_date: '2026-10-20',
      semester: '2026-2',
    })

    const editInit = buildInitialScoreFormValues({
      isEdit: true,
      editingRow: scoreRow({ exam_date: '2026-10-01T00:00:00', score: 77 }),
      classes: [],
      semesters: [],
    })
    expect(editInit.exam_date).toBe('2026-10-01')
    expect(editInit.score).toBe(77)
  })
})

describe('scores pure logic: filter params, batch rules, stats, grade avg, analysis query', () => {
  it('buildScoreListParams serializes only backend-supported query keys', () => {
    expect(buildScoreListParams(baseFilters, 1, 20)).toEqual({
      class_id: undefined,
      subject_id: undefined,
      student_id: undefined,
      semester: undefined,
      exam_type: undefined,
      page: 1,
      page_size: 20,
    })
    const params = buildScoreListParams(
      {
        classId: 4,
        subjectId: 2,
        semester: '2026-2',
        examType: '期中考试',
        studentId: 9,
        examDate: '2026-10-01',
      },
      3,
      50,
    )
    expect(params).toEqual({
      class_id: 4,
      subject_id: 2,
      student_id: 9,
      semester: '2026-2',
      exam_type: '期中考试',
      page: 3,
      page_size: 50,
    })
    expect(params).not.toHaveProperty('exam_date')
    expect(params).not.toHaveProperty('keyword')
  })

  it('buildExportParams fetches page 1 with page_size 1000 and active filters', () => {
    expect(
      buildExportParams({ ...baseFilters, classId: 6, examType: '月考' }),
    ).toEqual({
      class_id: 6,
      subject_id: undefined,
      student_id: undefined,
      semester: undefined,
      exam_type: '月考',
      page: 1,
      page_size: 1000,
    })
  })

  it('buildBatchConditionParams includes exam_date for batch endpoints and omits empty optionals as undefined', () => {
    expect(
      buildBatchConditionParams({
        classId: 7,
        semester: '',
        subjectId: null,
        examType: '',
        examDate: '',
      }),
    ).toEqual({
      class_id: 7,
      semester: undefined,
      subject_id: undefined,
      exam_type: undefined,
      exam_date: undefined,
    })
    expect(
      buildBatchConditionParams({
        classId: 7,
        semester: '2026-1',
        subjectId: 3,
        examType: '测验',
        examDate: '2026-09-12',
      }),
    ).toEqual({
      class_id: 7,
      semester: '2026-1',
      subject_id: 3,
      exam_type: '测验',
      exam_date: '2026-09-12',
    })
  })

  it('canSubmitBatchDelete enforces class required, positive count and exact DELETE token', () => {
    expect(canSubmitBatchDelete({ classId: null, previewCount: 10, confirmText: 'DELETE' })).toBe(false)
    expect(canSubmitBatchDelete({ classId: 1, previewCount: null, confirmText: 'DELETE' })).toBe(false)
    expect(canSubmitBatchDelete({ classId: 1, previewCount: 0, confirmText: 'DELETE' })).toBe(false)
    expect(canSubmitBatchDelete({ classId: 1, previewCount: 3, confirmText: '' })).toBe(false)
    expect(canSubmitBatchDelete({ classId: 1, previewCount: 3, confirmText: 'delete' })).toBe(false)
    expect(canSubmitBatchDelete({ classId: 1, previewCount: 3, confirmText: 'DELETE ' })).toBe(false)
    expect(canSubmitBatchDelete({ classId: 1, previewCount: 3, confirmText: 'DELETE' })).toBe(true)
    expect(
      canSubmitBatchDelete({ classId: 1, previewCount: 3, confirmText: 'DELETE', deleting: true }),
    ).toBe(false)
  })

  it('getScoreBadgeVariant bands by score ratio with 90/60 thresholds and non-100 full score', () => {
    expect(getScoreBadgeVariant(90, 100)).toBe('success')
    expect(getScoreBadgeVariant(89.99, 100)).toBe('warning')
    expect(getScoreBadgeVariant(60, 100)).toBe('warning')
    expect(getScoreBadgeVariant(59.5, 100)).toBe('destructive')
    expect(getScoreBadgeVariant(108, 120)).toBe('success')
    expect(getScoreBadgeVariant(72, 120)).toBe('warning')
    expect(getScoreBadgeVariant(70, 120)).toBe('destructive')
    expect(getScoreBadgeVariant(90, null)).toBe('success')
    expect(getScoreBadgeVariant(90, 0)).toBe('success')
  })

  it('calculatePageStatistics mirrors legacy page-level average/max/min and null on empty', () => {
    expect(calculatePageStatistics([])).toBeNull()
    const stats = calculatePageStatistics([
      scoreRow({ id: 1, score: 80 }),
      scoreRow({ id: 2, score: 91 }),
      scoreRow({ id: 3, score: 60 }),
    ])
    expect(stats?.max).toBe(91)
    expect(stats?.min).toBe(60)
    expect(stats?.average).toBeCloseTo(77, 5)
  })

  it('findLatestExamForSubject picks latest exam_date among rows of selected subject only', () => {
    const rows = [
      scoreRow({ id: 1, subject_id: 1, exam_date: '2026-09-01', exam_type: '开学考', semester: '2026-1' }),
      scoreRow({ id: 2, subject_id: 2, exam_date: '2026-12-01', exam_type: '期末', semester: '2026-1' }),
      scoreRow({ id: 3, subject_id: 1, exam_date: '2026-11-15T00:00:00', exam_type: '期中考试', semester: '2026-2' }),
    ]
    expect(findLatestExamForSubject(rows, 1)).toEqual({
      semester: '2026-2',
      exam_type: '期中考试',
      exam_date: '2026-11-15',
    })
    expect(findLatestExamForSubject(rows, 99)).toBeNull()
    expect(findLatestExamForSubject(rows, null)).toBeNull()
    expect(findLatestExamForSubject([scoreRow({ exam_date: null })], 1)).toBeNull()
  })

  it('pickGradeAverageForSubject returns hit value including 0, and null when unmatched', () => {
    const list = [
      { id: 1, subject_id: 1, avg_score: 0 },
      { id: 2, subject_id: 2, avg_score: 81.5 },
    ]
    expect(pickGradeAverageForSubject(list, 1)).toBe(0)
    expect(pickGradeAverageForSubject(list, 2)).toBe(81.5)
    expect(pickGradeAverageForSubject(list, 3)).toBeNull()
    expect(pickGradeAverageForSubject([], 1)).toBeNull()
    expect(pickGradeAverageForSubject(undefined, 1)).toBeNull()
  })

  it('analysis URL keeps legacy 4-key order and appends exam_date only when non-empty', () => {
    expect(buildAnalysisUrl(baseFilters)).toBe('/analysis')
    expect(
      buildAnalysisUrl({
        classId: 5,
        semester: '2026-2',
        examType: '期中考试',
        subjectId: 12,
      }),
    ).toBe(`/analysis?${new URLSearchParams({
      class_id: '5',
      semester: '2026-2',
      exam_type: '期中考试',
      subject_id: '12',
    }).toString()}`)
    // With examDate set, exam_date is appended after the original 4 keys.
    const withDate = buildAnalysisSearchParams({
      classId: 5,
      semester: '2026-2',
      examType: '期中考试',
      subjectId: 12,
      examDate: '2026-10-10',
    } as Parameters<typeof buildAnalysisSearchParams>[0])
    expect([...withDate.keys()]).toEqual([
      'class_id',
      'semester',
      'exam_type',
      'subject_id',
      'exam_date',
    ])
    expect(withDate.get('exam_date')).toBe('2026-10-10')
    expect(withDate.get('subject_id')).toBe('12')
    // Empty examDate omits exam_date and preserves 4-key output byte-for-byte.
    const noDate = buildAnalysisSearchParams({
      classId: 5,
      semester: '2026-2',
      examType: '期中考试',
      subjectId: 12,
      examDate: '',
    } as Parameters<typeof buildAnalysisSearchParams>[0])
    expect([...noDate.keys()]).toEqual(['class_id', 'semester', 'exam_type', 'subject_id'])
    expect(noDate.get('exam_date')).toBeNull()
    expect(noDate.toString()).toBe(
      new URLSearchParams({
        class_id: '5',
        semester: '2026-2',
        exam_type: '期中考试',
        subject_id: '12',
      }).toString(),
    )
    const partial = buildAnalysisSearchParams({
      classId: null,
      semester: '2026-1',
      examType: '',
      subjectId: 9,
    })
    expect([...partial.keys()].sort()).toEqual(['semester', 'subject_id'])
    expect(partial.get('semester')).toBe('2026-1')
    expect(partial.get('subject_id')).toBe('9')
    expect(partial.get('class_id')).toBeNull()
    expect(partial.get('exam_type')).toBeNull()
  })

  it('buildUpdateScorePayload with editingRow sends only changed fields (no unchanged keys)', () => {
    const editing = scoreRow({
      subject_id: 5,
      score: 80,
      exam_type: '期中考试',
      exam_date: '2026-10-01T00:00:00',
      semester: '2026-1',
    })
    const base = {
      student_id: 10,
      subject_id: 5,
      class_id: 1,
      score: 80,
      exam_type: '期中考试',
      exam_date: '2026-10-01',
      semester: '2026-1',
    }
    expect(
      (buildUpdateScorePayload as (v: typeof base, row?: typeof editing) => unknown)(base, editing),
    ).toEqual({})
    expect(
      (buildUpdateScorePayload as (v: typeof base, row?: typeof editing) => unknown)(
        { ...base, semester: '2026-2' },
        editing,
      ),
    ).toEqual({ semester: '2026-2' })
    expect(
      (buildUpdateScorePayload as (v: typeof base, row?: typeof editing) => unknown)(
        { ...base, exam_type: '模拟考试', score: 95.5, semester: '2026-2' },
        editing,
      ),
    ).toEqual({ exam_type: '模拟考试', score: 95.5, semester: '2026-2' })
    expect(
      (buildUpdateScorePayload as (v: typeof base, row?: typeof editing) => unknown)(
        { ...base, subject_id: 6, exam_date: '2026-10-02' },
        editing,
      ),
    ).toEqual({ subject_id: 6, exam_date: '2026-10-02' })
  })

  it('buildBatchImportPayload maps rows to backend batch items with exam_type fallback and null date', () => {
    const payload = buildBatchImportPayload({
      rows: [
        { student_no: '001', subject_id: 2, subject_name: '数学', score: 99 },
        { student_no: '002', subject_id: 2, subject_name: '数学', score: 0 },
      ],
      classId: 4,
      semester: '2026-2',
      examType: '',
      examDate: '',
    })
    expect(payload).toEqual({
      scores: [
        {
          student_no: '001',
          class_id: 4,
          subject_id: 2,
          score: 99,
          exam_type: DEFAULT_EXAM_TYPE,
          exam_date: null,
          semester: '2026-2',
        },
        {
          student_no: '002',
          class_id: 4,
          subject_id: 2,
          score: 0,
          exam_type: DEFAULT_EXAM_TYPE,
          exam_date: null,
          semester: '2026-2',
        },
      ],
    })
  })

  it('grade average row helpers normalize options, filter nulls and detect negatives', () => {
    expect(
      normalizeGradeSubjectRows([
        { id: 3, name: '英语', full_score: 100 },
        { subject_id: 4, subject_name: '物理', full_score: 120 },
      ]),
    ).toEqual([
      { subject_id: 3, subject_name: '英语', full_score: 100 },
      { subject_id: 4, subject_name: '物理', full_score: 120 },
    ])
    const items = buildGradeAverageItems([
      { subject_id: 1, avg_score: 75.5 },
      { subject_id: 2, avg_score: 0 },
      { subject_id: 3, avg_score: null },
    ])
    expect(items).toEqual([
      { subject_id: 1, avg_score: 75.5 },
      { subject_id: 2, avg_score: 0 },
    ])
    expect(hasNegativeGradeAverage([{ avg_score: -0.5 }])).toBe(true)
    expect(hasNegativeGradeAverage([{ avg_score: 0 }, { avg_score: null }])).toBe(false)
  })

  it('filterScoreRelatedSubjectOptions filters is_score_related strictly and enriches full_score/name', () => {
    const options = filterScoreRelatedSubjectOptions(
      [
        { id: 1, class_id: 5, subject_id: 1, subject_name: '语文', is_teaching: true, is_score_related: true },
        { id: 2, class_id: 5, subject_id: 2, subject_name: null, is_teaching: true, is_score_related: false },
        { id: 3, class_id: 5, subject_id: 3, subject_name: '体育', is_teaching: true, is_score_related: true },
      ],
      subjects,
    )
    expect(options).toEqual([
      { id: 1, name: '语文', full_score: 100 },
      { id: 3, name: '体育', full_score: null },
    ])
  })

  it('enrichScoreNames fills missing student_name/subject_name from dictionaries without overwriting existing ones', () => {
    const students: StudentItem[] = [
      { id: 10, name: '张三', student_no: '001', class_id: 1 },
    ]
    const rows = [
      scoreRow({ id: 1, student_id: 10, subject_id: 1, student_name: undefined, subject_name: null }),
      scoreRow({ id: 2, student_id: 10, subject_id: 1, student_name: '已有名', subject_name: '已有科' }),
    ]
    expect(enrichScoreNames(rows, students, subjects)).toEqual([
      expect.objectContaining({ id: 1, student_name: '张三', subject_name: '语文' }),
      expect.objectContaining({ id: 2, student_name: '已有名', subject_name: '已有科' }),
    ])
  })

  it('examTypeDisplayLabel maps protocol constants to i18n labels and passes custom strings through', () => {
    expect(COMMON_EXAM_TYPES).toEqual(['期中考试', '期末考试', '月考', '测验', '模拟考试'])
    const dict: Record<string, string> = { examTypeMidterm: 'Midterm Exam' }
    const t = (key: string) => dict[key] ?? key
    expect(examTypeDisplayLabel('期中考试', t)).toBe('Midterm Exam')
    expect(examTypeDisplayLabel('开学考', t)).toBe('开学考')
  })
})

describe('extractErrorDetail', () => {
  it('extracts non-empty string response.data.detail and never returns raw transport strings otherwise', () => {
    expect(extractErrorDetail({ response: { status: 400, data: { detail: '成绩必须在 0-100 之间' } } })).toBe(
      '成绩必须在 0-100 之间',
    )
    expect(extractErrorDetail(new Error('Network Error'))).toBeNull()
    expect(extractErrorDetail({ message: 'Request failed', response: { status: 500, data: {} } })).toBeNull()
    expect(extractErrorDetail({ response: { data: { detail: '   ' } } })).toBeNull()
    expect(extractErrorDetail(null)).toBeNull()
  })
})
