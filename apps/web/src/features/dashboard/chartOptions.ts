import type { EChartsOption } from 'echarts'
import type { ExamSubjectRateItem } from './types'

export const CHART_COLORS = {
  excellent: '#15803D',
  good: '#0F766E',
  pass: '#B45309',
  low: '#DC2626',
  neutral: '#64748B',
} as const

type RecordLike = Record<string, unknown>

export function getScoreRateColor(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return CHART_COLORS.neutral
  if (value >= 90) return CHART_COLORS.excellent
  if (value >= 80) return CHART_COLORS.good
  if (value >= 60) return CHART_COLORS.pass
  return CHART_COLORS.low
}

export function buildSubjectScoreRateBarOption(
  subjects: ExamSubjectRateItem[] | null | undefined,
  labels: { fullScoreLabel: string; rateLabel: string; gradeAvgLabel: string },
): EChartsOption {
  const list = (Array.isArray(subjects) ? [...subjects] : []).reverse()

  return {
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown): string => {
        const arr = Array.isArray(params) ? params : params && typeof params === 'object' ? [params] : []
        if (!arr.length) return ''
        const firstRaw = arr[0]
        const first = firstRaw && typeof firstRaw === 'object' ? (firstRaw as RecordLike) : null
        const idx = first && typeof first.dataIndex === 'number' ? first.dataIndex : -1
        const subject = list[idx]
        if (!subject) return ''
        const lines = [
          `<b>${subject.subject_name ?? ''}</b>`,
          `${labels.fullScoreLabel}: ${subject.full_score ?? '-'}`,
          `${labels.rateLabel}: ${subject.score_rate}%`,
        ]
        if (subject.grade_avg_entered !== null && subject.grade_avg_entered !== undefined) {
          lines.push(`${labels.gradeAvgLabel}: ${subject.grade_avg_entered}`)
        }
        return lines.join('<br/>')
      },
    },
    grid: { left: 80, right: 45, top: 10, bottom: 25 },
    xAxis: {
      type: 'value',
      max: 100,
      axisLabel: { formatter: '{value}%' },
    },
    yAxis: {
      type: 'category',
      data: list.map((s) => s.subject_name ?? ''),
    },
    series: [
      {
        type: 'bar',
        barWidth: '55%',
        data: list.map((s) => ({
          value: s.score_rate,
          itemStyle: { color: getScoreRateColor(s.score_rate) },
        })),
        label: { show: true, position: 'right', formatter: '{c}%' },
      },
    ],
  }
}
