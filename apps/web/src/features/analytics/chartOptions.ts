import type { EChartsOption } from 'echarts'
import type {
  ExamSegmentBucket,
  StudentRankTrendItem,
  SubjectTrendData,
} from './types'

export const CHART_COLORS = {
  excellent: '#15803D',
  good: '#0F766E',
  pass: '#B45309',
  low: '#DC2626',
  neutral: '#64748B',
  primary: '#0F766E',
  grade: '#2563EB',
} as const

type RecordLike = Record<string, unknown>

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function normalizeSingleParam(params: unknown): RecordLike | null {
  const raw = Array.isArray(params) ? params[0] : params
  return raw && typeof raw === 'object' ? (raw as RecordLike) : null
}

export function getScoreRateColor(value: number | null | undefined): string {
  if (!isFiniteNumber(value)) return CHART_COLORS.neutral
  if (value >= 90) return CHART_COLORS.excellent
  if (value >= 80) return CHART_COLORS.good
  if (value >= 60) return CHART_COLORS.pass
  return CHART_COLORS.low
}

export function formatPercentValue(value: number | null | undefined): string {
  if (!isFiniteNumber(value)) return '-'
  return `${Math.round(value * 10) / 10}%`
}

export function buildSegmentBarOption(
  segments: ExamSegmentBucket[] | null | undefined,
  labels: { peopleUnit: string },
): EChartsOption {
  const list = Array.isArray(segments) ? segments : []
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 48, right: 24, top: 40, bottom: 50 },
    xAxis: {
      type: 'category',
      data: list.map((s) => s.label),
      axisLabel: { rotate: 35 },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      name: labels.peopleUnit,
    },
    series: [
      {
        name: labels.peopleUnit,
        type: 'bar',
        barWidth: '60%',
        data: list.map((s) => ({
          value: s.count,
          itemStyle: { color: getScoreRateColor(Number.parseInt(s.label, 10)) },
        })),
        label: { show: true, position: 'top' },
      },
    ],
  }
}

export interface BalanceRadarItem {
  name: string
  fullScore?: number | null
  classAvg?: number | null
  classRate?: number | null
  gradeAvg?: number | null
  gradeRate?: number | null
}

export interface BalanceRadarLabels {
  className: string
  gradeName: string
  fullScoreLabel: string
  rateLabel: string
  noDataLabel: string
}

function radarFullScore(item: BalanceRadarItem): number {
  return isFiniteNumber(item.fullScore) && item.fullScore > 0 ? item.fullScore : 100
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function buildSubjectBalanceRadarOption(
  items: BalanceRadarItem[] | null | undefined,
  labels: BalanceRadarLabels,
): EChartsOption {
  const list = Array.isArray(items) ? items : []
  const fullScores = list.map(radarFullScore)

  const classValues = list.map((it, idx) => {
    if (isFiniteNumber(it.classAvg)) return it.classAvg
    if (isFiniteNumber(it.classRate)) return round2((it.classRate * fullScores[idx]) / 100)
    return 0
  })

  const gradeValues = list.map((it, idx) => {
    if (isFiniteNumber(it.gradeAvg)) return it.gradeAvg
    if (isFiniteNumber(it.gradeRate)) return round2((it.gradeRate * fullScores[idx]) / 100)
    return 0
  })

  return {
    tooltip: {
      trigger: 'item',
      formatter: (params: unknown): string => {
        const p = normalizeSingleParam(params)
        if (!p) return ''
        const isGrade =
          p.dataIndex === 1 || (p.dataIndex === undefined && p.name === labels.gradeName)
        const header = isGrade ? labels.gradeName : labels.className
        const lines = list.map((it, idx) => {
          if (isGrade) {
            const hasGrade = isFiniteNumber(it.gradeAvg) || isFiniteNumber(it.gradeRate)
            if (!hasGrade) return `${it.name}: ${labels.noDataLabel}`
            const rate = isFiniteNumber(it.gradeAvg)
              ? fullScores[idx] > 0
                ? (it.gradeAvg / fullScores[idx]) * 100
                : null
              : isFiniteNumber(it.gradeRate)
                ? it.gradeRate
                : null
            return `${it.name} — ${labels.fullScoreLabel}: ${gradeValues[idx]}/${fullScores[idx]}, ${labels.rateLabel}: ${formatPercentValue(rate)}`
          }
          const rate = isFiniteNumber(it.classRate)
            ? it.classRate
            : fullScores[idx] > 0
              ? (classValues[idx] / fullScores[idx]) * 100
              : null
          return `${it.name} — ${labels.fullScoreLabel}: ${classValues[idx]}/${fullScores[idx]}, ${labels.rateLabel}: ${formatPercentValue(rate)}`
        })
        return [`<b>${header}</b>`, ...lines].join('<br/>')
      },
    },
    legend: { bottom: 0, data: [labels.className, labels.gradeName] },
    radar: {
      indicator: list.map((it, idx) => ({ name: it.name, max: fullScores[idx] })),
    },
    series: [
      {
        type: 'radar',
        data: [
          {
            name: labels.className,
            value: classValues,
            itemStyle: { color: CHART_COLORS.primary },
            areaStyle: { opacity: 0.2 },
          },
          {
            name: labels.gradeName,
            value: gradeValues,
            itemStyle: { color: CHART_COLORS.grade },
            areaStyle: { opacity: 0.1 },
          },
        ],
      },
    ],
  }
}

function extractParamNumericValue(param: unknown): number {
  const p = normalizeSingleParam(param)
  if (!p) return 0
  const raw = p.value
  if (isFiniteNumber(raw)) return raw
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

export function buildStudentRankTrendOption(
  trend: StudentRankTrendItem[] | null | undefined,
  labels: {
    rankAxisName: string
    formatRankLabel?: (rank: number) => string
    formatTooltip?: (item: StudentRankTrendItem) => string
  },
): EChartsOption {
  const list = Array.isArray(trend) ? trend : []
  const seriesLabel: RecordLike = { show: true, position: 'top' }
  if (labels.formatRankLabel) {
    const formatter = labels.formatRankLabel
    seriesLabel.formatter = (params: unknown): string => formatter(extractParamNumericValue(params))
  }

  return {
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown): string => {
        const arr = Array.isArray(params) ? params : params ? [params] : []
        if (!arr.length) return ''
        const first = normalizeSingleParam(arr[0])
        const idx = first && typeof first.dataIndex === 'number' ? first.dataIndex : 0
        const item = list[idx]
        if (!item) return ''
        if (labels.formatTooltip) return labels.formatTooltip(item)
        return `${item.label}: ${item.rank}`
      },
    },
    grid: { left: 56, right: 32, top: 36, bottom: 56 },
    xAxis: {
      type: 'category',
      boundaryGap: true,
      data: list.map((t) => t.label),
      axisLabel: { rotate: 25 },
    },
    yAxis: {
      type: 'value',
      name: labels.rankAxisName,
      inverse: true,
      minInterval: 1,
    },
    series: [
      {
        name: labels.rankAxisName,
        type: 'line',
        smooth: true,
        symbolSize: 9,
        data: list.map((t) => t.rank),
        label: seriesLabel,
        lineStyle: { width: 3 },
        itemStyle: { color: CHART_COLORS.primary },
        areaStyle: { opacity: 0.15 },
      },
    ],
  }
}

export interface StudentSubjectBarDatum {
  name: string
  score: number
  fullScore: number
  scoreRate: number
}

export function buildStudentSubjectBarOption(
  items: StudentSubjectBarDatum[] | null | undefined,
  labels: {
    scoreUnit: string
    formatTooltip?: (item: StudentSubjectBarDatum) => string
  },
): EChartsOption {
  const list = Array.isArray(items) ? items : []
  return {
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown): string => {
        const arr = Array.isArray(params) ? params : params ? [params] : []
        if (!arr.length) return ''
        const first = normalizeSingleParam(arr[0])
        const idx = first && typeof first.dataIndex === 'number' ? first.dataIndex : 0
        const item = list[idx]
        if (!item) return ''
        if (labels.formatTooltip) return labels.formatTooltip(item)
        return `${item.name}: ${item.score} / ${item.fullScore} ${labels.scoreUnit}`
      },
    },
    grid: { left: 52, right: 30, top: 36, bottom: 56 },
    xAxis: {
      type: 'category',
      data: list.map((it) => it.name),
      axisLabel: { rotate: 30 },
    },
    yAxis: {
      type: 'value',
      min: 0,
    },
    series: [
      {
        type: 'bar',
        barWidth: '50%',
        data: list.map((it) => ({
          value: it.score,
          itemStyle: { color: getScoreRateColor(it.scoreRate) },
        })),
        label: { show: true, position: 'top' },
      },
    ],
  }
}

export function buildSubjectCompareTrendOption(
  data: SubjectTrendData | null | undefined,
  labels: { subjectName: string; noScoreText: string; scoreUnit: string },
): EChartsOption {
  const exams = data && Array.isArray(data.exams) ? data.exams : []
  const students = data && Array.isArray(data.students) ? data.students : []

  return {
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown): string => {
        const arr = Array.isArray(params) ? params : params && typeof params === 'object' ? [params] : []
        if (!arr.length) return ''
        const first = normalizeSingleParam(arr[0])
        const axisValue = first && typeof first.axisValue === 'string' ? first.axisValue : ''
        const lines: string[] = [`<b>${axisValue}</b>`]
        for (const raw of arr) {
          const p = raw && typeof raw === 'object' ? (raw as RecordLike) : null
          if (!p) continue
          const marker = typeof p.marker === 'string' ? p.marker : ''
          const name = typeof p.seriesName === 'string' ? p.seriesName : ''
          const value = p.value
          const text =
            value === null || value === undefined || (typeof value === 'number' && Number.isNaN(value))
              ? labels.noScoreText
              : `${String(value)} ${labels.scoreUnit}`
          lines.push(`${marker} ${name}: ${text}`.replace(/\s+/g, ' ').trim())
        }
        return lines.join('<br/>')
      },
    },
    legend: { bottom: 0, data: students.map((s) => s.student_name) },
    grid: { left: '8%', right: '4%', top: 40, bottom: 60 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: exams.map((e) => e.label),
      axisLabel: { rotate: 30 },
    },
    yAxis: {
      type: 'value',
      name: labels.subjectName,
      min: 0,
    },
      series: students.map((stu) => ({
      name: stu.student_name,
      type: 'line',
      smooth: true,
      connectNulls: false,
      symbolSize: 8,
      data: Array.isArray(stu.scores) ? stu.scores : [],
    })),
  }
}
