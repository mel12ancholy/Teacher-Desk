import { describe, expect, it } from 'vitest'
import type { EChartsOption } from 'echarts'
import {
  CHART_COLORS,
  buildSegmentBarOption,
  buildStudentRankTrendOption,
  buildStudentSubjectBarOption,
  buildSubjectBalanceRadarOption,
  buildSubjectCompareTrendOption,
  formatPercentValue,
  getScoreRateColor,
} from './chartOptions'

type BarDatum = { value: number; itemStyle?: { color?: string } }
type AnyRecord = Record<string, unknown>

function seriesList(option: EChartsOption): AnyRecord[] {
  const s = option.series
  return (Array.isArray(s) ? s : s ? [s] : []) as AnyRecord[]
}

function tooltipText(option: EChartsOption, param: unknown): string {
  const tip = option.tooltip as { formatter?: (p: unknown) => string } | undefined
  expect(typeof tip?.formatter).toBe('function')
  return tip!.formatter!(param)
}

describe('analytics chartOptions pure functions', () => {
  it('maps score rate percentages to design-system semantic hex colors and handles null', () => {
    expect(getScoreRateColor(95)).toBe(CHART_COLORS.excellent)
    expect(getScoreRateColor(90)).toBe(CHART_COLORS.excellent)
    expect(getScoreRateColor(85)).toBe(CHART_COLORS.good)
    expect(getScoreRateColor(80)).toBe(CHART_COLORS.good)
    expect(getScoreRateColor(60)).toBe(CHART_COLORS.pass)
    expect(getScoreRateColor(59.9)).toBe(CHART_COLORS.low)
    expect(getScoreRateColor(0)).toBe(CHART_COLORS.low)
    expect(getScoreRateColor(null)).toBe(CHART_COLORS.neutral)
    expect(getScoreRateColor(undefined)).toBe(CHART_COLORS.neutral)
    expect(getScoreRateColor(Number.NaN)).toBe(CHART_COLORS.neutral)
  })

  it('formats percentage values with at most one decimal and "-" for nullish/NaN', () => {
    expect(formatPercentValue(88.25)).toBe('88.3%')
    expect(formatPercentValue(90)).toBe('90%')
    expect(formatPercentValue(85.5)).toBe('85.5%')
    expect(formatPercentValue(null)).toBe('-')
    expect(formatPercentValue(undefined)).toBe('-')
    expect(formatPercentValue(Number.NaN)).toBe('-')
  })

  it('builds segment bar option with 10-point band labels, unit and band colors; safe on empty/null', () => {
    const segs = [
      { label: '90-100', count: 5 },
      { label: '80-90', count: 12 },
      { label: '60-70', count: 8 },
      { label: '0-10', count: 1 },
    ]
    const option = buildSegmentBarOption(segs, { peopleUnit: '人数' })
    expect((option.xAxis as AnyRecord).type).toBe('category')
    expect((option.xAxis as AnyRecord).data).toEqual(['90-100', '80-90', '60-70', '0-10'])
    expect((option.yAxis as AnyRecord).minInterval).toBe(1)
    expect((option.yAxis as AnyRecord).name).toBe('人数')
    const data = seriesList(option)[0].data as BarDatum[]
    expect(data.map((d) => d.value)).toEqual([5, 12, 8, 1])
    expect(data[0].itemStyle?.color).toBe(CHART_COLORS.excellent)
    expect(data[1].itemStyle?.color).toBe(CHART_COLORS.good)
    expect(data[2].itemStyle?.color).toBe(CHART_COLORS.pass)
    expect(data[3].itemStyle?.color).toBe(CHART_COLORS.low)

    for (const input of [null, undefined, []]) {
      const emptyOpt = buildSegmentBarOption(input, { peopleUnit: '人数' })
      expect((emptyOpt.xAxis as AnyRecord).data).toEqual([])
      expect((seriesList(emptyOpt)[0].data as unknown[])).toEqual([])
    }
  })

  it('builds balance radar with indicator max from effective full score (not hardcoded 100) and raw-score values', () => {
    const items = [
      { name: '数学', fullScore: 150, classAvg: 112.5, classRate: 75, gradeAvg: null, gradeRate: 70 },
      { name: '英语', fullScore: 120, classAvg: 96, classRate: 80, gradeAvg: 102, gradeRate: null },
      { name: '未知满分', fullScore: 0, classAvg: 50, classRate: 50, gradeAvg: null, gradeRate: null },
    ]
    const labels = {
      className: '本班',
      gradeName: '年级',
      fullScoreLabel: '满分',
      rateLabel: '得分率',
      noDataLabel: '无成绩',
    }
    const option = buildSubjectBalanceRadarOption(items, labels)
    const radar = option.radar as AnyRecord
    expect(radar.indicator).toEqual([
      { name: '数学', max: 150 },
      { name: '英语', max: 120 },
      { name: '未知满分', max: 100 },
    ])

    const data = seriesList(option)[0].data as Array<AnyRecord & { value: number[]; itemStyle: { color: string } }>
    expect(data).toHaveLength(2)
    expect(data[0].name).toBe('本班')
    expect(data[0].value).toEqual([112.5, 96, 50])
    expect(data[0].itemStyle.color).toBe(CHART_COLORS.primary)
    expect(data[1].name).toBe('年级')
    // Math grade: gradeAvg null -> gradeRate 70% of 150 = 105; English grade: entered raw gradeAvg 102 preferred; third null -> 0 placeholder
    expect(data[1].value).toEqual([105, 102, 0])
    expect(data[1].itemStyle.color).toBe(CHART_COLORS.grade)
    expect((option.legend as AnyRecord).data).toEqual(['本班', '年级'])

    // Tooltip for class series item (dataIndex 0) contains raw value/full and percentage rate
    const classTip = tooltipText(option, { seriesName: '本班', name: '本班', value: data[0].value, dataIndex: 0 })
    expect(classTip).toContain('150')
    expect(classTip).toContain('75%')
    expect(classTip).toContain('80%')

    // Tooltip for grade series item (dataIndex 1): third subject has no grade data -> noDataLabel, second uses entered avg 102 -> 85%
    const gradeTip = tooltipText(option, { seriesName: '年级', name: '年级', value: data[1].value, dataIndex: 1 })
    expect(gradeTip).toContain('102')
    expect(gradeTip).toContain('85%')
    expect(gradeTip).toContain('无成绩')
  })

  it('handles radar input missing fullScore via fallback or classRate derivation safely on empty/null', () => {
    const derived = buildSubjectBalanceRadarOption(
      [{ name: '物理', fullScore: null, classAvg: null, classRate: 75, gradeAvg: null, gradeRate: 60 }],
      {
        className: 'C',
        gradeName: 'G',
        fullScoreLabel: 'Full',
        rateLabel: 'Rate',
        noDataLabel: 'N/A',
      },
    )
    expect(((derived.radar as AnyRecord).indicator as AnyRecord[])[0].max).toBe(100)
    const d = seriesList(derived)[0].data as Array<{ value: number[] }>
    expect(d[0].value).toEqual([75])
    expect(d[1].value).toEqual([60])

    for (const input of [null, undefined, []]) {
      const opt = buildSubjectBalanceRadarOption(input, {
        className: 'C',
        gradeName: 'G',
        fullScoreLabel: 'Full',
        rateLabel: 'Rate',
        noDataLabel: 'N/A',
      })
      expect((opt.radar as AnyRecord).indicator).toEqual([])
      const emptyData = seriesList(opt)[0].data as Array<{ value: number[] }>
      expect(emptyData[0].value).toEqual([])
      expect(emptyData[1].value).toEqual([])
    }
  })

  it('derives radar grade tooltip rate from same source as gradeValues when gradeAvg and gradeRate both exist', () => {
    const option = buildSubjectBalanceRadarOption(
      [{ name: '物理', fullScore: 150, classAvg: 105, classRate: 70, gradeAvg: 90, gradeRate: 70 }],
      {
        className: '本班',
        gradeName: '年级',
        fullScoreLabel: '满分',
        rateLabel: '得分率',
        noDataLabel: '无成绩',
      },
    )
    const data = seriesList(option)[0].data as Array<{ value: number[] }>
    expect(data[1].value).toEqual([90])

    const gradeTip = tooltipText(option, { dataIndex: 1, seriesName: '年级', name: '年级' })
    expect(gradeTip).toContain('90/150')
    expect(gradeTip).toContain('60%')
    expect(gradeTip).not.toContain('70%')
  })

  it('falls back radar full score to 100 without Infinity/NaN in grade tooltip when fullScore is 0 or missing', () => {
    const option = buildSubjectBalanceRadarOption(
      [
        { name: 'ZeroFull', fullScore: 0, classAvg: 50, classRate: 50, gradeAvg: 80, gradeRate: 40 },
        { name: 'MissingFull', classAvg: 40, classRate: 40, gradeAvg: 75 },
      ],
      {
        className: 'C',
        gradeName: 'G',
        fullScoreLabel: 'Full',
        rateLabel: 'Rate',
        noDataLabel: 'N/A',
      },
    )
    const indicators = (option.radar as AnyRecord).indicator as Array<{ max: number }>
    expect(indicators.map((i) => i.max)).toEqual([100, 100])

    const gradeTip = tooltipText(option, { dataIndex: 1, seriesName: 'G', name: 'G' })
    expect(gradeTip).toContain('ZeroFull — Full: 80/100, Rate: 80%')
    expect(gradeTip).toContain('MissingFull — Full: 75/100, Rate: 75%')
    expect(gradeTip).not.toContain('Infinity')
    expect(gradeTip).not.toContain('NaN')
  })

  it('builds inverted-y rank trend line option with point labels and custom tooltips', () => {
    const trend = [
      { key: 'k1', label: 'A', total_score: 250, rank: 5, class_student_count: 40 },
      { key: 'k2', label: 'B', total_score: 270, rank: 2, class_student_count: 40 },
    ]
    const option = buildStudentRankTrendOption(trend, {
      rankAxisName: '班级排名',
      formatRankLabel: (rank) => `R${rank}`,
      formatTooltip: (item) => `${item.label}:${item.rank}/${item.class_student_count}`,
    })
    expect((option.yAxis as AnyRecord).inverse).toBe(true)
    expect((option.yAxis as AnyRecord).minInterval).toBe(1)
    expect((option.yAxis as AnyRecord).name).toBe('班级排名')
    expect((option.xAxis as AnyRecord).data).toEqual(['A', 'B'])
    const series = seriesList(option)[0]
    expect(series.data).toEqual([5, 2])
    expect((series.itemStyle as AnyRecord).color).toBe(CHART_COLORS.primary)
    expect((series.label as AnyRecord).position).toBe('top')
    expect(tooltipText(option, [{ dataIndex: 1 }])).toBe('B:2/40')
    expect(tooltipText(option, [])).toBe('')

    const empty = buildStudentRankTrendOption([], {
      rankAxisName: 'rank',
    })
    expect(seriesList(empty)[0].data).toEqual([])
  })

  it('builds single-exam subject bar option with band colors and score/full/rate tooltip', () => {
    const items = [
      { name: '数学', score: 135, fullScore: 150, scoreRate: 90 },
      { name: '英语', score: 45, fullScore: 100, scoreRate: 45 },
    ]
    const option = buildStudentSubjectBarOption(items, {
      scoreUnit: '分',
      formatTooltip: (it) => `${it.name} ${it.score}/${it.fullScore} ${it.scoreRate}%`,
    })
    expect((option.xAxis as AnyRecord).data).toEqual(['数学', '英语'])
    expect((option.yAxis as AnyRecord).min).toBe(0)
    const data = seriesList(option)[0].data as BarDatum[]
    expect(data.map((d) => d.value)).toEqual([135, 45])
    expect(data[0].itemStyle?.color).toBe(CHART_COLORS.excellent)
    expect(data[1].itemStyle?.color).toBe(CHART_COLORS.low)
    expect(tooltipText(option, [{ dataIndex: 0 }])).toBe('数学 135/150 90%')
    expect(seriesList(buildStudentSubjectBarOption(null, { scoreUnit: 'pts' }))[0].data).toEqual([])
  })

  it('builds multi-student subject compare trend with connectNulls=false and localized no-score tooltip', () => {
    const option = buildSubjectCompareTrendOption(
      {
        exams: [
          { key: 'k1', label: 'E1' },
          { key: 'k2', label: 'E2' },
        ],
        students: [
          { student_id: 1, student_name: '张三', scores: [88, null] },
          { student_id: 2, student_name: '李四', scores: [76, 91] },
        ],
      },
      { subjectName: '数学', noScoreText: '无成绩', scoreUnit: '分' },
    )
    expect((option.xAxis as AnyRecord).boundaryGap).toBe(false)
    expect((option.xAxis as AnyRecord).data).toEqual(['E1', 'E2'])
    expect((option.yAxis as AnyRecord).name).toBe('数学')
    expect((option.legend as AnyRecord).data).toEqual(['张三', '李四'])
    const series = seriesList(option)
    expect(series).toHaveLength(2)
    expect(series[0].type).toBe('line')
    expect(series[0].connectNulls).toBe(false)
    expect(series[0].data).toEqual([88, null])
    const tip = tooltipText(option, [
      { axisValue: 'E2', marker: '*', seriesName: '张三', value: null },
      { marker: '*', seriesName: '李四', value: 91 },
    ])
    expect(tip).toContain('E2')
    expect(tip).toContain('无成绩')
    expect(tip).toContain('91')

    const empty = buildSubjectCompareTrendOption(null, {
      subjectName: 'Math',
      noScoreText: 'No score',
      scoreUnit: 'pts',
    })
    expect(seriesList(empty)).toEqual([])
    expect((empty.xAxis as AnyRecord).data).toEqual([])
  })
})
