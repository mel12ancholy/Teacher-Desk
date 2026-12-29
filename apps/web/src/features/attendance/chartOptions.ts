import type { EChartsOption } from 'echarts'
import { extractDateKey } from './calendar'
import type { AttendanceRecord } from './types'

// Semantic state colors aligned with docs/architecture/ui-design-system.md (no purple-blue gradients).
const COLOR_PRESENT = '#15803D'
const COLOR_ABSENT = '#DC2626'
const COLOR_LATE = '#B45309'
const COLOR_LEAVE = '#64748B'

export interface StatusLabelMap {
  present: string
  absent: string
  late: string
  leave: string
}

export function buildStatusPieOption(
  records: AttendanceRecord[],
  labels: { title: string; statuses: StatusLabelMap },
): EChartsOption {
  const counts = { present: 0, absent: 0, late: 0, leave: 0 }
  for (const record of records ?? []) {
    if (record.status === 'present') counts.present += 1
    else if (record.status === 'absent') counts.absent += 1
    else if (record.status === 'late') counts.late += 1
    else if (record.status === 'leave') counts.leave += 1
  }

  return {
    title: { text: labels.title, left: 'center' },
    tooltip: { trigger: 'item' },
    legend: { bottom: 0 },
    series: [
      {
        type: 'pie',
        radius: '60%',
        label: { formatter: '{b}: {c} ({d}%)' },
        data: [
          { name: labels.statuses.present, value: counts.present, itemStyle: { color: COLOR_PRESENT } },
          { name: labels.statuses.absent, value: counts.absent, itemStyle: { color: COLOR_ABSENT } },
          { name: labels.statuses.late, value: counts.late, itemStyle: { color: COLOR_LATE } },
          { name: labels.statuses.leave, value: counts.leave, itemStyle: { color: COLOR_LEAVE } },
        ],
      },
    ],
  }
}

export function buildClassComparisonOption(
  records: AttendanceRecord[],
  labels: { title: string; unknownClass: string; classNames?: Record<number, string> },
): EChartsOption {
  const groups = new Map<string, { total: number; present: number }>()
  for (const record of records ?? []) {
    const name =
      (record.class_name && record.class_name.trim()) ||
      (labels.classNames && labels.classNames[record.class_id]) ||
      labels.unknownClass
    let group = groups.get(name)
    if (!group) {
      group = { total: 0, present: 0 }
      groups.set(name, group)
    }
    group.total += 1
    if (record.status === 'present') group.present += 1
  }

  const names = [...groups.keys()]
  const rates = names.map((name) => {
    const group = groups.get(name)
    const rate = group && group.total > 0 ? (group.present / group.total) * 100 : 0
    return rate.toFixed(1)
  })

  return {
    title: { text: labels.title, left: 'center' },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: names },
    yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
    series: [
      {
        type: 'bar',
        data: rates,
        label: { show: true, position: 'top', formatter: '{c}%' },
        itemStyle: {
          color: (params: unknown) => {
            const value = Number((params as { value?: unknown } | null)?.value)
            if (value >= 90) return COLOR_PRESENT
            if (value >= 70) return COLOR_LATE
            return COLOR_ABSENT
          },
        },
      },
    ],
  }
}

export function buildTrendOption(
  records: AttendanceRecord[],
  labels: { title: string; presentRate: string; absentCount: string; unknownDate: string },
): EChartsOption {
  const byDate = new Map<string, { total: number; present: number; absent: number }>()
  for (const record of records ?? []) {
    const key = extractDateKey(record.date) || labels.unknownDate
    let group = byDate.get(key)
    if (!group) {
      group = { total: 0, present: 0, absent: 0 }
      byDate.set(key, group)
    }
    group.total += 1
    if (record.status === 'present') group.present += 1
    else if (record.status === 'absent') group.absent += 1
  }

  const dates = [...byDate.keys()].sort((a, b) => a.localeCompare(b))
  const presentRates = dates.map((date) => {
    const group = byDate.get(date)
    const rate = group && group.total > 0 ? (group.present / group.total) * 100 : 0
    return rate.toFixed(1)
  })
  const absentCounts = dates.map((date) => byDate.get(date)?.absent ?? 0)

  return {
    title: { text: labels.title, left: 'center' },
    tooltip: { trigger: 'axis' },
    legend: { data: [labels.presentRate, labels.absentCount], bottom: 0 },
    xAxis: { type: 'category', data: dates },
    yAxis: [
      { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
      { type: 'value', minInterval: 1 },
    ],
    series: [
      {
        name: labels.presentRate,
        type: 'line',
        smooth: true,
        yAxisIndex: 0,
        data: presentRates,
      },
      {
        name: labels.absentCount,
        type: 'bar',
        yAxisIndex: 1,
        data: absentCounts,
      },
    ],
  }
}
