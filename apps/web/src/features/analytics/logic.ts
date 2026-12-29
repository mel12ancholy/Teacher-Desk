import type {
  ClassExamItem,
  ExamRankingItem,
  ExamReportData,
  ExamTypeFullScoreItem,
  StudentAnalysisData,
  StudentRankTrendItem,
  SubjectItem,
} from './types'

export interface ExamKeyParts {
  examType: string
  examDate: string
}

export function parsePositiveInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

export function parseSelectNumber(value: unknown): number | null {
  return parsePositiveInt(value)
}

export function isValidIsoDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map((part) => Number(part))
  const date = new Date(y, m - 1, d)
  return (
    date.getFullYear() === y &&
    date.getMonth() === m - 1 &&
    date.getDate() === d
  )
}

export function buildExamKey(examType: string, examDate: string): string {
  return `${examType}|${examDate}`
}

export function parseExamKeyParts(
  source: string | { key?: string; exam_type?: string; date?: string } | null | undefined,
): ExamKeyParts {
  if (source === null || source === undefined) return { examType: '', examDate: '' }
  const obj = typeof source === 'string' ? null : source
  const key = typeof source === 'string' ? source : typeof source.key === 'string' ? source.key : ''
  const idx = key.lastIndexOf('|')
  const fallbackType = idx >= 0 ? key.slice(0, idx) : key
  const fallbackDate = idx >= 0 ? key.slice(idx + 1) : ''
  const examType =
    obj && typeof obj.exam_type === 'string' && obj.exam_type !== '' ? obj.exam_type : key ? fallbackType : ''
  const examDate =
    obj && typeof obj.date === 'string' && obj.date !== '' ? obj.date : key ? fallbackDate : ''
  return { examType, examDate }
}

export function pickInitialExam(
  exams: ClassExamItem[] | null | undefined,
  defaultExamType?: string,
  defaultExamDate?: string,
): ClassExamItem | null {
  const list = Array.isArray(exams) ? exams : []
  if (!list.length) return null
  const typeFilter = typeof defaultExamType === 'string' ? defaultExamType.trim() : ''

  if (typeof defaultExamDate === 'string' && isValidIsoDate(defaultExamDate)) {
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i]
      const date = item.date || parseExamKeyParts(item).examDate
      if (date === defaultExamDate) {
        return item
      }
    }
  }

  if (typeFilter) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].exam_type === typeFilter) return list[i]
    }
  }

  return list[list.length - 1] ?? null
}

export type RankChangeKind = 'up' | 'down' | 'same' | 'none'

export function getRankChangeMeta(change: number | null | undefined): {
  kind: RankChangeKind
  amount: number
} {
  if (change === null || change === undefined || !Number.isFinite(change)) {
    return { kind: 'none', amount: 0 }
  }
  if (change > 0) return { kind: 'up', amount: change }
  if (change < 0) return { kind: 'down', amount: -change }
  return { kind: 'same', amount: 0 }
}

export function filterVisibleRankings(
  rankings: ExamRankingItem[] | null | undefined,
  onlyChanged: boolean,
): ExamRankingItem[] {
  const list = Array.isArray(rankings) ? rankings : []
  if (!onlyChanged) return list
  return list.filter((r) => r.rank_change !== null && r.rank_change !== undefined && r.rank_change !== 0)
}

export type RankingSortField = 'rank' | 'total_score' | 'norm_total'

export function sortRankings(
  rankings: ExamRankingItem[] | null | undefined,
  field: RankingSortField,
  direction: 'asc' | 'desc',
): ExamRankingItem[] {
  const list = Array.isArray(rankings) ? [...rankings] : []
  const factor = direction === 'asc' ? 1 : -1
  return list.sort((a, b) => ((a[field] ?? 0) - (b[field] ?? 0)) * factor)
}

export function gradeComparisonClassName(
  row: { score_rate?: number | null; grade_avg?: number | null } | null | undefined,
): string {
  if (!row || row.grade_avg === null || row.grade_avg === undefined) return ''
  if (row.score_rate === null || row.score_rate === undefined) return ''
  if (row.grade_avg === row.score_rate) return ''
  return row.score_rate >= row.grade_avg
    ? 'text-success font-semibold'
    : 'text-destructive font-semibold'
}

export function buildSubjectRankings(
  report: ExamReportData | null | undefined,
  subject: { subject_name?: string | null; full_score?: number | null } | null | undefined,
): Array<{ student_name: string; score: number }> {
  if (!report || !subject || !subject.subject_name) return []
  const name = subject.subject_name
  const rows: Array<{ student_name: string; score: number }> = []
  for (const r of Array.isArray(report.rankings) ? report.rankings : []) {
    const raw = r.subject_scores ? r.subject_scores[name] : null
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      rows.push({ student_name: r.student_name, score: raw })
    }
  }
  return rows.sort((a, b) => b.score - a.score)
}

export function formatScoreWithFullScore(
  score: number | null | undefined,
  fullScore: number | null | undefined,
): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return '-'
  if (typeof fullScore === 'number' && Number.isFinite(fullScore) && fullScore !== 100) {
    return `${score}/${fullScore}`
  }
  return `${score}`
}

export function formatPercentMetric(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-'
  return `${value}%`
}

export function filterRankTrendByExamKeys(
  trend: StudentRankTrendItem[] | null | undefined,
  selectedKeys: string[] | null | undefined,
): StudentRankTrendItem[] {
  const list = Array.isArray(trend) ? trend : []
  const keySet = new Set(Array.isArray(selectedKeys) ? selectedKeys : [])
  return list.filter((item) => keySet.has(item.key))
}

export interface StudentSubjectBarItem {
  name: string
  score: number
  fullScore: number
  scoreRate: number
}

export function buildStudentSubjectBarItems(
  analysis: StudentAnalysisData | null | undefined,
  selectedExamKey: string,
): StudentSubjectBarItem[] {
  if (!analysis || !Array.isArray(analysis.exam_details)) return []
  const detail = analysis.exam_details.find((e) => e.key === selectedExamKey)
  if (!detail || !detail.subject_scores) return []

  const fullByName = new Map<string, number>()
  for (const s of Array.isArray(analysis.subject_analysis) ? analysis.subject_analysis : []) {
    fullByName.set(
      s.subject_name,
      typeof s.full_score === 'number' && Number.isFinite(s.full_score) && s.full_score > 0
        ? s.full_score
        : 100,
    )
  }

  const items: StudentSubjectBarItem[] = []
  for (const [name, rawScore] of Object.entries(detail.subject_scores)) {
    if (typeof rawScore !== 'number' || !Number.isFinite(rawScore)) continue
    const fullScore = fullByName.get(name) ?? 100
    const scoreRate = Math.round(((rawScore / fullScore) * 100) * 10) / 10
    items.push({ name, score: rawScore, fullScore, scoreRate })
  }
  return items
}

export function resolveFallbackFullScore(
  subjectId: number,
  examType: string,
  subjects: SubjectItem[] | null | undefined,
  examTypeFullScores: ExamTypeFullScoreItem[] | null | undefined,
): number {
  const typeRow = (Array.isArray(examTypeFullScores) ? examTypeFullScores : []).find(
    (row) =>
      row.subject_id === subjectId &&
      row.exam_type === examType &&
      typeof row.full_score === 'number' &&
      Number.isFinite(row.full_score) &&
      row.full_score > 0,
  )
  if (typeRow) return typeRow.full_score

  const subjectRow = (Array.isArray(subjects) ? subjects : []).find(
    (s) =>
      s.id === subjectId &&
      typeof s.full_score === 'number' &&
      Number.isFinite(s.full_score) &&
      s.full_score > 0,
  )
  if (subjectRow && typeof subjectRow.full_score === 'number') return subjectRow.full_score

  return 100
}
