import { describe, expect, it } from 'vitest'
import type { EChartsOption } from 'echarts'
import { buildClassComparisonOption, buildStatusPieOption, buildTrendOption } from './chartOptions'
import type { AttendanceRecord } from './types'

const records: AttendanceRecord[] = [
  { id: 1, student_id: 1, class_id: 1, class_name: '一班', date: '2026-12-02T00:00:00', status: 'present' },
  { id: 2, student_id: 2, class_id: 1, class_name: '一班', date: '2026-12-01T00:00:00', status: 'present' },
  { id: 3, student_id: 3, class_id: 1, class_name: '一班', date: '2026-12-02T00:00:00', status: 'late' },
  { id: 4, student_id: 4, class_id: 2, class_name: '二班', date: '2026-12-01T00:00:00', status: 'absent' },
  { id: 5, student_id: 5, class_id: 2, class_name: null, date: '2026-12-02T00:00:00', status: 'leave' },
]

const statusLabels = { present: '出勤', absent: '缺勤', late: '迟到', leave: '请假' }

function asRecord<T>(value: T): Record<string, unknown> {
  return value as unknown as Record<string, unknown>
}

function seriesOf(option: EChartsOption): Array<Record<string, unknown>> {
  const series = (option as Record<string, unknown>).series
  return (Array.isArray(series) ? series : [series]) as Array<Record<string, unknown>>
}

describe('pure ECharts option builders (only import type echarts)', () => {
  it('builds status distribution pie option with legacy structure and localized names', () => {
    const option = buildStatusPieOption(records, { title: '考勤状态分布', statuses: statusLabels })
    const rec = asRecord(option)
    expect(rec.title).toEqual({ text: '考勤状态分布', left: 'center' })
    expect(rec.tooltip).toEqual({ trigger: 'item' })
    expect(rec.legend).toEqual({ bottom: 0 })

    const s = seriesOf(option)[0]
    expect(s.type).toBe('pie')
    expect(s.radius).toBe('60%')
    expect(s.label).toEqual({ formatter: '{b}: {c} ({d}%)' })
    const data = s.data as Array<{ name: string; value: number; itemStyle: { color: string } }>
    expect(data.map((d) => [d.name, d.value])).toEqual([
      ['出勤', 2],
      ['缺勤', 1],
      ['迟到', 1],
      ['请假', 1],
    ])
    for (const item of data) {
      expect(typeof item.itemStyle.color).toBe('string')
      expect(item.itemStyle.color.startsWith('#')).toBe(true)
    }
  })

  it('builds class comparison bar option with classNames fallback, 0-100 axis and rate thresholds', () => {
    const option = buildClassComparisonOption(records, {
      title: '各班级出勤率对比',
      unknownClass: '未知班级',
      classNames: { 2: '二班' },
    })
    const rec = asRecord(option)
    expect(rec.title).toEqual({ text: '各班级出勤率对比', left: 'center' })
    expect(rec.tooltip).toEqual({ trigger: 'axis' })
    expect(rec.xAxis).toEqual({ type: 'category', data: ['一班', '二班'] })
    expect(asRecord(rec.yAxis).min).toBe(0)
    expect(asRecord(rec.yAxis).max).toBe(100)

    const s = seriesOf(option)[0]
    expect(s.type).toBe('bar')
    // 一班: 2 present / 3 total -> '66.7'; 二班: class_name null on record 5 -> fallback classes map '二班' (1 present? record 5 is leave -> 0 present of 2 -> '0.0')
    expect(s.data).toEqual(['66.7', '0.0'])

    const itemStyle = asRecord(s.itemStyle)
    const colorFn = itemStyle.color as (params: { value: unknown }) => string
    expect(colorFn({ value: '95.0' })).toBe('#15803D')
    expect(colorFn({ value: '90' })).toBe('#15803D')
    expect(colorFn({ value: '85' })).toBe('#B45309')
    expect(colorFn({ value: '70' })).toBe('#B45309')
    expect(colorFn({ value: '69.9' })).toBe('#DC2626')
  })

  it('builds class comparison fallback for unmapped class_name using unknownClass label', () => {
    const option = buildClassComparisonOption(
      [{ id: 1, student_id: 1, class_id: 99, date: '2026-12-01', status: 'present', class_name: null }],
      { title: 'Compare', unknownClass: 'Unknown class' },
    )
    expect(asRecord(asRecord(option).xAxis).data).toEqual(['Unknown class'])
  })

  it('builds dual-axis trend option with sorted dates, present rate line and absent count bar', () => {
    const option = buildTrendOption(records, {
      title: '考勤趋势变化',
      presentRate: '出勤率',
      absentCount: '缺勤人数',
      unknownDate: '未知日期',
    })
    const rec = asRecord(option)
    expect(rec.title).toEqual({ text: '考勤趋势变化', left: 'center' })
    expect(rec.legend).toEqual({ data: ['出勤率', '缺勤人数'], bottom: 0 })
    expect(asRecord(rec.xAxis).data).toEqual(['2026-12-01', '2026-12-02'])
    expect(Array.isArray(rec.yAxis)).toBe(true)
    expect((rec.yAxis as Array<Record<string, unknown>>)).toHaveLength(2)

    const series = seriesOf(option)
    expect(series).toHaveLength(2)
    // Dec 1: 1 present of 2 -> 50.0; Dec 2: 1 present of 3 -> 33.3
    expect(series[0]).toMatchObject({
      name: '出勤率',
      type: 'line',
      smooth: true,
      data: ['50.0', '33.3'],
      yAxisIndex: 0,
    })
    // Dec 1: 1 absent; Dec 2: 0 absent
    expect(series[1]).toMatchObject({
      name: '缺勤人数',
      type: 'bar',
      data: [1, 0],
      yAxisIndex: 1,
    })
  })
})
