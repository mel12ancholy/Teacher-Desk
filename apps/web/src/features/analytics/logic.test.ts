import { describe, expect, it } from 'vitest'
import {
  buildExamKey,
  buildStudentSubjectBarItems,
  buildSubjectRankings,
  filterRankTrendByExamKeys,
  filterVisibleRankings,
  formatPercentMetric,
  formatScoreWithFullScore,
  getRankChangeMeta,
  gradeComparisonClassName,
  isValidIsoDate,
  parseExamKeyParts,
  parsePositiveInt,
  parseSelectNumber,
  pickInitialExam,
  resolveFallbackFullScore,
  sortRankings,
} from './logic'
import type { ClassExamItem, ExamReportData, StudentAnalysisData } from './types'

const exams: ClassExamItem[] = [
  { key: '月考|2026-09-15', label: '2026-09-15 月考', exam_type: '月考', date: '2026-09-15', student_count: 40 },
  { key: '期中考试|2026-11-01', label: '2026-11-01 期中考试', exam_type: '期中考试', date: '2026-11-01', student_count: 40 },
  { key: '月考|2026-12-05', label: '2026-12-05 月考', exam_type: '月考', date: '2026-12-05', student_count: 38 },
]

const report: ExamReportData = {
  exam: { key: '期中考试|2026-11-01', label: '2026-11-01 期中考试', exam_type: '期中考试', date: '2026-11-01' },
  prev_exam: { key: '月考|2026-09-15', label: '2026-09-15 月考' },
  summary: {
    student_count: 3,
    avg: 80,
    median: 81,
    max: 92,
    min: 68,
    std_dev: 10,
    excellent_rate: 33.3,
    pass_rate: 100,
    low_rate: 0,
  },
  subjects: [
    {
      subject_id: 1,
      subject_name: '语文',
      full_score: 120,
      avg: 96,
      score_rate: 80,
      max: 110,
      min: 80,
      std_dev: 8,
      excellent_rate: 30,
      pass_rate: 100,
      low_rate: 0,
      grade_avg: 78,
      grade_avg_entered: null,
    },
  ],
  segments: [],
  rankings: [
    { student_id: 1, student_name: '甲', total_score: 270, norm_total: 270, subject_scores: { 语文: 110, 数学: 90 }, rank: 1, prev_rank: 3, rank_change: 2 },
    { student_id: 2, student_name: '乙', total_score: 260, norm_total: 260, subject_scores: { 语文: 110, 数学: 95 }, rank: 2, prev_rank: 2, rank_change: 0 },
    { student_id: 3, student_name: '丙', total_score: 200, norm_total: 200, subject_scores: { 语文: null }, rank: 3, prev_rank: null, rank_change: null },
    { student_id: 4, student_name: '丁', total_score: 180, norm_total: 180, subject_scores: { 语文: 90 }, rank: 4, prev_rank: 1, rank_change: -3 },
  ],
  critical: {
    excellence: [{ student_id: 5, student_name: '戊', avg_score: 88.2, gap: 1.8 }],
    pass: [],
  },
}

describe('analytics pure logic', () => {
  it('parses positive integers and select numbers with strict invalid fallback', () => {
    expect(parsePositiveInt('3')).toBe(3)
    expect(parsePositiveInt(' 12 ')).toBe(12)
    expect(parsePositiveInt('0')).toBeNull()
    expect(parsePositiveInt('-2')).toBeNull()
    expect(parsePositiveInt('1.5')).toBeNull()
    expect(parsePositiveInt('abc')).toBeNull()
    expect(parsePositiveInt('')).toBeNull()
    expect(parsePositiveInt(null)).toBeNull()

    expect(parseSelectNumber('5')).toBe(5)
    expect(parseSelectNumber('')).toBeNull()
    expect(parseSelectNumber('abc')).toBeNull()
    expect(parseSelectNumber('0')).toBeNull()
  })

  it('validates ISO calendar dates without rollover', () => {
    expect(isValidIsoDate('2026-11-01')).toBe(true)
    expect(isValidIsoDate('2026-02-30')).toBe(false)
    expect(isValidIsoDate('2026-13-01')).toBe(false)
    expect(isValidIsoDate('2026-1-1')).toBe(false)
    expect(isValidIsoDate('abc')).toBe(false)
    expect(isValidIsoDate('')).toBe(false)
  })

  it('parses exam key into exam_type and exam_date with report exam fields preferred', () => {
    expect(buildExamKey('期中考试', '2026-11-01')).toBe('期中考试|2026-11-01')
    expect(parseExamKeyParts('期中考试|2026-11-01')).toEqual({ examType: '期中考试', examDate: '2026-11-01' })
    expect(parseExamKeyParts({ key: '期中考试|2026-11-01', exam_type: '期末考试', date: '2027-01-10' })).toEqual({
      examType: '期末考试',
      examDate: '2027-01-10',
    })
    expect(parseExamKeyParts({ key: '期中考试|2026-11-01' })).toEqual({ examType: '期中考试', examDate: '2026-11-01' })
    expect(parseExamKeyParts(null)).toEqual({ examType: '', examDate: '' })
    expect(parseExamKeyParts('')).toEqual({ examType: '', examDate: '' })
  })

  it('picks initial exam by exam_date + exam_type, then exam_type, then latest exam', () => {
    expect(pickInitialExam([], '月考')).toBeNull()
    expect(pickInitialExam(exams, '', '')?.key).toBe('月考|2026-12-05')
    expect(pickInitialExam(exams, '期中考试')?.key).toBe('期中考试|2026-11-01')
    expect(pickInitialExam(exams, '月考')?.key).toBe('月考|2026-12-05')
    expect(pickInitialExam(exams, '不存在的类型')?.key).toBe('月考|2026-12-05')
    expect(pickInitialExam(exams, '月考', '2026-09-15')?.key).toBe('月考|2026-09-15')
    expect(pickInitialExam(exams, '', '2026-09-15')?.key).toBe('月考|2026-09-15')
    expect(pickInitialExam(exams, '月考', '2026-02-30')?.key).toBe('月考|2026-12-05')
    expect(pickInitialExam(exams, '月考', '2026-09-16')?.key).toBe('月考|2026-12-05')
  })

  it('computes rank change direction: positive rank_change means improved rank (进步)', () => {
    expect(getRankChangeMeta(3)).toEqual({ kind: 'up', amount: 3 })
    expect(getRankChangeMeta(-2)).toEqual({ kind: 'down', amount: 2 })
    expect(getRankChangeMeta(0)).toEqual({ kind: 'same', amount: 0 })
    expect(getRankChangeMeta(null)).toEqual({ kind: 'none', amount: 0 })
    expect(getRankChangeMeta(undefined)).toEqual({ kind: 'none', amount: 0 })
  })

  it('filters visible rankings by onlyChanged (drops null and 0 changes only)', () => {
    expect(filterVisibleRankings(report.rankings, false)).toHaveLength(4)
    expect(filterVisibleRankings(report.rankings, true).map((r) => r.student_id)).toEqual([1, 4])
    expect(filterVisibleRankings(null, true)).toEqual([])
  })

  it('sorts rankings without mutating source array', () => {
    const copy = [...report.rankings]
    const sorted = sortRankings(report.rankings, 'total_score', 'asc')
    expect(sorted.map((r) => r.total_score)).toEqual([180, 200, 260, 270])
    expect(report.rankings).toEqual(copy)
  })

  it('computes grade comparison styling class using school score rate comparison', () => {
    expect(gradeComparisonClassName({ score_rate: 85, grade_avg: 80 })).toContain('text-success')
    expect(gradeComparisonClassName({ score_rate: 75, grade_avg: 80 })).toContain('text-destructive')
    expect(gradeComparisonClassName({ score_rate: 80, grade_avg: 80 })).toBe('')
    expect(gradeComparisonClassName({ score_rate: 80, grade_avg: null })).toBe('')
    expect(gradeComparisonClassName(null)).toBe('')
  })

  it('builds subject rank dialog rows sorted desc and skipping null scores', () => {
    const rows = buildSubjectRankings(report, { subject_name: '语文', full_score: 120 })
    expect(rows).toEqual([
      { student_name: '甲', score: 110 },
      { student_name: '乙', score: 110 },
      { student_name: '丁', score: 90 },
    ])
    expect(buildSubjectRankings(null, { subject_name: '语文', full_score: 120 })).toEqual([])
    expect(buildSubjectRankings(report, null)).toEqual([])
  })

  it('formats score with full score suffix only when non-100 full score applies', () => {
    expect(formatScoreWithFullScore(120, 150)).toBe('120/150')
    expect(formatScoreWithFullScore(88, 100)).toBe('88')
    expect(formatScoreWithFullScore(88, null)).toBe('88')
    expect(formatScoreWithFullScore(null, 150)).toBe('-')
    expect(formatPercentMetric(85.5)).toBe('85.5%')
    expect(formatPercentMetric(null)).toBe('-')
    expect(formatPercentMetric(undefined)).toBe('-')
  })

  it('filters student rank trend by selected exam keys preserving chronological order', () => {
    const trend = [
      { key: 'k1', label: 'A', total_score: 100, rank: 3, class_student_count: 40 },
      { key: 'k2', label: 'B', total_score: 120, rank: 1, class_student_count: 40 },
      { key: 'k3', label: 'C', total_score: 110, rank: 2, class_student_count: 40 },
    ]
    expect(filterRankTrendByExamKeys(trend, ['k3', 'k1']).map((t) => t.key)).toEqual(['k1', 'k3'])
    expect(filterRankTrendByExamKeys(trend, [])).toEqual([])
    expect(filterRankTrendByExamKeys(null, ['k1'])).toEqual([])
  })

  it('builds single-exam subject bar items with per-subject full score fallback to 100', () => {
    const analysis: StudentAnalysisData = {
      summary: { total_exams: 1, max_score: 90, max_score_subject: '数学', min_score: 80, min_score_subject: '英语' },
      exam_details: [{ key: 'k1', label: 'A', subject_scores: { 数学: 90, 英语: 40, 缺考: null }, total_score: 130 }],
      subject_analysis: [
        { subject_id: 1, subject_name: '数学', full_score: 150, avg_score: 90, score_rate: 60, max_score: 90 },
        { subject_id: 2, subject_name: '英语', full_score: 100, avg_score: 40, score_rate: 40, max_score: 40 },
      ],
    }
    const items = buildStudentSubjectBarItems(analysis, 'k1')
    expect(items).toEqual([
      { name: '数学', score: 90, fullScore: 150, scoreRate: 60 },
      { name: '英语', score: 40, fullScore: 100, scoreRate: 40 },
    ])
    expect(buildStudentSubjectBarItems(analysis, 'missing')).toEqual([])
    expect(buildStudentSubjectBarItems(null, 'k1')).toEqual([])
  })

  it('resolves fallback full score as exam-type default -> subject default -> 100', () => {
    const subjects = [
      { id: 1, name: '数学', full_score: 120 },
      { id: 2, name: '体育', full_score: 60 },
      { id: 3, name: '未知', full_score: null },
    ]
    const typeDefaults = [{ id: 1, subject_id: 1, exam_type: '期末考试', full_score: 150 }]
    expect(resolveFallbackFullScore(1, '期末考试', subjects, typeDefaults)).toBe(150)
    expect(resolveFallbackFullScore(1, '期中考试', subjects, typeDefaults)).toBe(120)
    expect(resolveFallbackFullScore(2, '期中考试', subjects, typeDefaults)).toBe(60)
    expect(resolveFallbackFullScore(3, '期中考试', subjects, typeDefaults)).toBe(100)
    expect(resolveFallbackFullScore(99, '期中考试', subjects, typeDefaults)).toBe(100)
  })
})
