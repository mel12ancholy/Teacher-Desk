import { describe, expect, it } from 'vitest'
import type { EChartsOption } from 'echarts'
import {
  CHART_COLORS,
  buildSubjectScoreRateBarOption,
  getScoreRateColor,
} from './chartOptions'

type AnyRecord = Record<string, unknown>

function tooltipText(option: EChartsOption, param: unknown): string {
  const tip = option.tooltip as { formatter?: (p: unknown) => string } | undefined
  expect(typeof tip?.formatter).toBe('function')
  return tip!.formatter!(param)
}

describe('dashboard chartOptions pure functions', () => {
  it('maps score rate values to semantic hex colors', () => {
    expect(getScoreRateColor(95)).toBe(CHART_COLORS.excellent)
    expect(getScoreRateColor(90)).toBe('#15803D')
    expect(getScoreRateColor(85)).toBe('#0F766E')
    expect(getScoreRateColor(60)).toBe('#B45309')
    expect(getScoreRateColor(20)).toBe('#DC2626')
    expect(getScoreRateColor(null)).toBe('#64748B')
  })

  it('reverses subjects for horizontal bar display without mutating source array', () => {
    const subjects = [
      { subject_id: 1, subject_name: '语文', full_score: 120, score_rate: 88 },
      { subject_id: 2, subject_name: '数学', full_score: 150, score_rate: 76.5 },
      { subject_id: 3, subject_name: '英语', full_score: 100, score_rate: 45 },
    ]
    const snapshot = subjects.map((s) => ({ ...s }))
    const option = buildSubjectScoreRateBarOption(subjects, {
      fullScoreLabel: '满分',
      rateLabel: '得分率',
      gradeAvgLabel: '年级均分（录入）',
    })

    expect(option.xAxis).toMatchObject({ type: 'value', max: 100 })
    expect((option.xAxis as AnyRecord & { axisLabel: AnyRecord }).axisLabel.formatter).toBe('{value}%')
    expect(option.yAxis).toMatchObject({ type: 'category', data: ['英语', '数学', '语文'] })

    const series = (Array.isArray(option.series) ? option.series : [option.series])[0] as AnyRecord
    expect(series.type).toBe('bar')
    expect((series.label as AnyRecord).formatter).toBe('{c}%')
    expect((series.label as AnyRecord).position).toBe('right')
    const data = series.data as Array<{ value: number; itemStyle: { color: string } }>
    expect(data.map((d) => d.value)).toEqual([45, 76.5, 88])
    expect(data[0].itemStyle.color).toBe('#DC2626')
    expect(data[1].itemStyle.color).toBe(CHART_COLORS.pass)
    expect(data[2].itemStyle.color).toBe('#0F766E')
    expect(subjects).toEqual(snapshot)
  })

  it('renders tooltip with full score, score rate and optional entered grade average line', () => {
    const option = buildSubjectScoreRateBarOption(
      [
        { subject_id: 1, subject_name: '数学', full_score: 150, score_rate: 75, grade_avg_entered: 110 },
        { subject_id: 2, subject_name: '语文', full_score: 120, score_rate: 80, grade_avg_entered: null },
      ],
      { fullScoreLabel: 'Full', rateLabel: 'Rate', gradeAvgLabel: 'GradeAvg' },
    )
    const withGrade = tooltipText(option, [{ dataIndex: 1, name: '数学' }])
    expect(withGrade).toContain('数学')
    expect(withGrade).toContain('150')
    expect(withGrade).toContain('75%')
    expect(withGrade).toContain('GradeAvg')
    expect(withGrade).toContain('110')

    const withoutGrade = tooltipText(option, [{ dataIndex: 0, name: '语文' }])
    expect(withoutGrade).toContain('120')
    expect(withoutGrade).toContain('80%')
    expect(withoutGrade).not.toContain('GradeAvg')
    expect(withoutGrade).not.toContain('null')

    expect(tooltipText(option, [])).toBe('')
    expect(tooltipText(option, [{ dataIndex: 99 }])).toBe('')
  })

  it('handles null/undefined/empty inputs without throwing', () => {
    for (const input of [null, undefined, []]) {
      const option = buildSubjectScoreRateBarOption(input, {
        fullScoreLabel: 'Full',
        rateLabel: 'Rate',
        gradeAvgLabel: 'GradeAvg',
      })
      expect((option.yAxis as AnyRecord).data).toEqual([])
      const series = (Array.isArray(option.series) ? option.series : [option.series])[0] as AnyRecord
      expect(series.data).toEqual([])
    }
  })
})
