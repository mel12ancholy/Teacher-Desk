import {
  BATCH_DELETE_CONFIRM_TOKEN,
  DEFAULT_EXAM_TYPE,
  DEFAULT_FULL_SCORE,
  EXAM_TYPE_LABEL_KEYS,
  EXPORT_PAGE_SIZE,
} from './constants'
import type {
  BatchCountParams,
  BatchImportRequest,
  ClassSubjectItem,
  ScoreCreatePayload,
  ScoreFormValues,
  ScoreListParams,
  ScoreRecord,
  ScoreUpdatePayload,
  StudentItem,
  SubjectOption,
} from './types'

export interface ScoreFilters {
  classId: number | null
  subjectId: number | null
  semester: string
  examType: string
  studentId: number | null
  examDate?: string
}

export interface AnalysisFilters {
  classId: number | null
  semester: string
  examType: string
  subjectId: number | null
  examDate?: string
}

export type ScoreValueErrorKey = 'scoreRequired' | 'scoreRangeError'

export interface ScoreFormErrors {
  student_id?: 'studentRequired'
  subject_id?: 'subjectRequired'
  score?: ScoreValueErrorKey
  semester?: 'semesterRequired'
}

export interface PageStatistics {
  average: number
  max: number
  min: number
}

export interface LatestExamRef {
  semester: string
  exam_type: string
  exam_date: string
}

export interface GradeSubjectInput {
  id?: number
  subject_id?: number
  name?: string
  subject_name?: string
  full_score?: number | null
}

export interface GradeSubjectRow {
  subject_id: number
  subject_name: string
  full_score: number | null
}

export function resolveEffectiveFullScore(input: {
  subjectId: number | null | undefined
  examType?: string | null
  subjects: ReadonlyArray<{ id: number; name?: string; full_score?: number | null }>
  examTypeFullScores: ReadonlyArray<{ subject_id: number; exam_type: string; full_score: number }>
  sessionFullScore?: number | null
}): number {
  const { subjectId, examType, subjects, examTypeFullScores, sessionFullScore } = input
  if (sessionFullScore !== null && sessionFullScore !== undefined) {
    return sessionFullScore
  }
  if (subjectId !== null && subjectId !== undefined) {
    if (examType) {
      const byType = examTypeFullScores.find(
        (row) => row.subject_id === subjectId && row.exam_type === examType,
      )
      if (byType) return byType.full_score
    }
    const subject = subjects.find((s) => s.id === subjectId)
    if (subject && subject.full_score) return subject.full_score
  }
  return DEFAULT_FULL_SCORE
}

export function findSessionFullScore(
  rows: ReadonlyArray<Pick<ScoreRecord, 'class_id' | 'subject_id' | 'exam_type' | 'exam_date' | 'full_score'>>,
  query: {
    classId: number | null | undefined
    subjectId: number | null | undefined
    examType: string
    examDate: string | null | undefined
  },
): number | null {
  if (!query.examDate || query.classId == null || query.subjectId == null) return null
  const targetDate = String(query.examDate).slice(0, 10)
  const hit = rows.find(
    (r) =>
      r.class_id === query.classId &&
      r.subject_id === query.subjectId &&
      r.exam_type === query.examType &&
      Boolean(r.exam_date) &&
      String(r.exam_date).slice(0, 10) === targetDate &&
      r.full_score !== null &&
      r.full_score !== undefined,
  )
  return hit && hit.full_score !== null && hit.full_score !== undefined ? hit.full_score : null
}

export function validateScoreValue(
  score: number | null | undefined,
  fullScore: number,
): ScoreValueErrorKey | null {
  if (score === null || score === undefined) return 'scoreRequired'
  if (typeof score !== 'number' || !Number.isFinite(score)) return 'scoreRangeError'
  if (score < 0 || score > fullScore) return 'scoreRangeError'
  return null
}

export function buildInitialScoreFormValues(input: {
  isEdit: boolean
  editingRow: ScoreRecord | null
  defaultClassId?: number | null
  classes: ReadonlyArray<{ id: number; name?: string }>
  semesters: ReadonlyArray<{ id?: number; name: string; year?: number | null }>
}): ScoreFormValues {
  const { isEdit, editingRow, defaultClassId, classes, semesters } = input
  if (isEdit && editingRow) {
    return {
      student_id: editingRow.student_id,
      subject_id: editingRow.subject_id,
      class_id: editingRow.class_id,
      score: editingRow.score,
      exam_type: editingRow.exam_type,
      exam_date: editingRow.exam_date ? String(editingRow.exam_date).slice(0, 10) : '',
      semester: editingRow.semester || '',
    }
  }
  return {
    student_id: null,
    subject_id: null,
    class_id: defaultClassId || classes[0]?.id || null,
    score: 0,
    exam_type: DEFAULT_EXAM_TYPE,
    exam_date: '',
    semester: semesters[0]?.name || '',
  }
}

export function validateScoreForm(
  values: ScoreFormValues,
  fullScore: number,
): ScoreFormErrors {
  const errors: ScoreFormErrors = {}
  if (values.student_id === null || values.student_id === undefined) {
    errors.student_id = 'studentRequired'
  }
  if (values.subject_id === null || values.subject_id === undefined) {
    errors.subject_id = 'subjectRequired'
  }
  const scoreError = validateScoreValue(values.score, fullScore)
  if (scoreError) errors.score = scoreError
  if (!values.semester) errors.semester = 'semesterRequired'
  return errors
}

export function buildCreateScorePayload(
  values: ScoreFormValues,
  students: ReadonlyArray<StudentItem>,
): ScoreCreatePayload {
  const student = students.find((s) => s.id === values.student_id)
  return {
    student_id: values.student_id ?? 0,
    subject_id: values.subject_id ?? 0,
    class_id: student?.class_id || values.class_id || 0,
    score: values.score ?? 0,
    exam_type: values.exam_type || DEFAULT_EXAM_TYPE,
    exam_date: values.exam_date || null,
    semester: values.semester,
  }
}

export function buildUpdateScorePayload(
  values: ScoreFormValues,
  editingRow?: ScoreRecord | null,
): ScoreUpdatePayload {
  if (!editingRow) {
    return {
      subject_id: values.subject_id ?? 0,
      score: values.score ?? 0,
      exam_type: values.exam_type || DEFAULT_EXAM_TYPE,
      exam_date: values.exam_date || null,
      semester: values.semester,
    }
  }
  const diff: ScoreUpdatePayload = {}
  if ((values.subject_id ?? 0) !== editingRow.subject_id) {
    diff.subject_id = values.subject_id ?? 0
  }
  if (values.score !== null && values.score !== undefined && values.score !== editingRow.score) {
    diff.score = values.score
  }
  const nextExamType = values.exam_type || DEFAULT_EXAM_TYPE
  if (nextExamType !== editingRow.exam_type) {
    diff.exam_type = nextExamType
  }
  const nextDate = values.exam_date || ''
  const prevDate = editingRow.exam_date ? String(editingRow.exam_date).slice(0, 10) : ''
  if (nextDate && nextDate !== prevDate) {
    diff.exam_date = nextDate
  }
  if (values.semester !== editingRow.semester) {
    diff.semester = values.semester
  }
  return diff
}

export function buildScoreListParams(
  filters: ScoreFilters,
  page: number,
  pageSize: number,
): ScoreListParams {
  return {
    class_id: filters.classId || undefined,
    subject_id: filters.subjectId || undefined,
    student_id: filters.studentId || undefined,
    semester: filters.semester || undefined,
    exam_type: filters.examType || undefined,
    page,
    page_size: pageSize,
  }
}

export function buildExportParams(filters: ScoreFilters): ScoreListParams {
  return buildScoreListParams(filters, 1, EXPORT_PAGE_SIZE)
}

export function buildBatchConditionParams(input: {
  classId: number | null
  semester: string
  subjectId: number | null
  examType: string
  examDate: string
}): BatchCountParams {
  return {
    class_id: input.classId as number,
    semester: input.semester || undefined,
    subject_id: input.subjectId ?? undefined,
    exam_type: input.examType || undefined,
    exam_date: input.examDate || undefined,
  }
}

export function canSubmitBatchDelete(input: {
  classId: number | null
  previewCount: number | null
  confirmText: string
  deleting?: boolean
}): boolean {
  return Boolean(
    input.classId &&
      input.previewCount !== null &&
      input.previewCount > 0 &&
      input.confirmText === BATCH_DELETE_CONFIRM_TOKEN &&
      !input.deleting,
  )
}

export function getScoreBadgeVariant(
  score: number,
  fullScore?: number | null,
): 'success' | 'warning' | 'destructive' {
  const pct = (score / (fullScore || DEFAULT_FULL_SCORE)) * 100
  if (pct >= 90) return 'success'
  if (pct >= 60) return 'warning'
  return 'destructive'
}

export function calculatePageStatistics(rows: ReadonlyArray<ScoreRecord>): PageStatistics | null {
  if (!rows || rows.length === 0) return null
  const nums = rows.map((s) => s.score).filter((s) => typeof s === 'number')
  if (nums.length === 0) return null
  const sum = nums.reduce((a, b) => a + b, 0)
  return {
    average: sum / nums.length,
    max: Math.max(...nums),
    min: Math.min(...nums),
  }
}

export function findLatestExamForSubject(
  rows: ReadonlyArray<ScoreRecord>,
  subjectId: number | null | undefined,
): LatestExamRef | null {
  if (!subjectId) return null
  const candidates = rows.filter((r) => r.subject_id === subjectId && Boolean(r.exam_date))
  if (candidates.length === 0) return null
  const latest = candidates.reduce((a, b) => {
    const da = a.exam_date ? String(a.exam_date).slice(0, 10) : ''
    const db = b.exam_date ? String(b.exam_date).slice(0, 10) : ''
    return db >= da ? b : a
  })
  if (!latest.exam_date) return null
  return {
    semester: latest.semester,
    exam_type: latest.exam_type,
    exam_date: String(latest.exam_date).slice(0, 10),
  }
}

export function pickGradeAverageForSubject(
  list: ReadonlyArray<{ subject_id: number; avg_score: number }> | null | undefined,
  subjectId: number | null | undefined,
): number | null {
  if (!list || subjectId === null || subjectId === undefined) return null
  const hit = list.find((item) => item.subject_id === subjectId)
  if (!hit || hit.avg_score === null || hit.avg_score === undefined) return null
  return hit.avg_score
}

export function buildAnalysisSearchParams(filters: AnalysisFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.classId) params.set('class_id', String(filters.classId))
  if (filters.semester) params.set('semester', filters.semester)
  if (filters.examType) params.set('exam_type', filters.examType)
  if (filters.subjectId) params.set('subject_id', String(filters.subjectId))
  if (filters.examDate) params.set('exam_date', filters.examDate)
  return params
}

export function filterScoresByExamDate(
  rows: ScoreRecord[],
  examDate?: string,
): ScoreRecord[] {
  if (!examDate) return rows
  return rows.filter(
    (row) => Boolean(row.exam_date) && String(row.exam_date).slice(0, 10) === examDate,
  )
}

export function extractBatchRowErrorIndices(
  errors: ReadonlyArray<string>,
): number[] | null {
  if (!errors || errors.length === 0) return null
  const indices: number[] = []
  for (const err of errors) {
    const match = /^第(\d+)行[:：]/.exec(err)
    if (!match) return null
    const lineNo = Number(match[1])
    if (!Number.isSafeInteger(lineNo) || lineNo < 1) return null
    indices.push(lineNo - 1)
  }
  return indices
}

export function hasOutOfRangeGradeAverage(
  rows: ReadonlyArray<{ avg_score?: number | null }>,
  max = 300,
): boolean {
  return rows.some(
    (r) =>
      r.avg_score !== null &&
      r.avg_score !== undefined &&
      (!Number.isFinite(r.avg_score) || r.avg_score < 0 || r.avg_score > max),
  )
}

export function buildAnalysisUrl(filters: AnalysisFilters): string {
  const search = buildAnalysisSearchParams(filters).toString()
  return search ? `/analysis?${search}` : '/analysis'
}

export function buildBatchImportPayload(input: {
  rows: ReadonlyArray<{
    student_no: string
    subject_id: number
    subject_name?: string
    score: number
  }>
  classId: number
  semester: string
  examType: string
  examDate: string
}): BatchImportRequest {
  return {
    scores: input.rows.map((r) => ({
      student_no: r.student_no,
      class_id: input.classId,
      subject_id: r.subject_id,
      score: r.score,
      exam_type: input.examType || DEFAULT_EXAM_TYPE,
      exam_date: input.examDate || null,
      semester: input.semester,
    })),
  }
}

export function normalizeGradeSubjectRows(rows: ReadonlyArray<GradeSubjectInput>): GradeSubjectRow[] {
  return rows.map((s) => ({
    subject_id: (s.subject_id || s.id) as number,
    subject_name: s.subject_name || s.name || '',
    full_score: s.full_score ?? null,
  }))
}

export function buildGradeAverageItems(
  rows: ReadonlyArray<{ subject_id: number; avg_score: number | null | undefined }>,
): Array<{ subject_id: number; avg_score: number }> {
  const items: Array<{ subject_id: number; avg_score: number }> = []
  for (const row of rows) {
    if (row.avg_score !== null && row.avg_score !== undefined) {
      items.push({ subject_id: row.subject_id, avg_score: row.avg_score })
    }
  }
  return items
}

export function hasNegativeGradeAverage(
  rows: ReadonlyArray<{ avg_score?: number | null }>,
): boolean {
  return rows.some((r) => r.avg_score !== null && r.avg_score !== undefined && r.avg_score < 0)
}

export function filterScoreRelatedSubjectOptions(
  classSubjects: ReadonlyArray<ClassSubjectItem>,
  allSubjects: ReadonlyArray<{ id: number; name: string; full_score?: number | null }>,
): SubjectOption[] {
  return classSubjects
    .filter((cs) => Boolean(cs.is_score_related))
    .map((cs) => {
      const base = allSubjects.find((s) => s.id === cs.subject_id)
      return {
        id: cs.subject_id,
        name: cs.subject_name || base?.name || '',
        full_score: base?.full_score ?? null,
      }
    })
}

export function examTypeDisplayLabel(
  examType: string,
  t: (key: string) => string,
): string {
  const key = EXAM_TYPE_LABEL_KEYS[examType]
  return key ? t(key) : examType
}

export function enrichScoreNames(
  rows: ReadonlyArray<ScoreRecord>,
  students: ReadonlyArray<StudentItem>,
  subjects: ReadonlyArray<SubjectOption>,
): ScoreRecord[] {
  return rows.map((row) => ({
    ...row,
    student_name:
      row.student_name ||
      students.find((st) => st.id === row.student_id)?.name ||
      '',
    subject_name:
      row.subject_name ||
      subjects.find((sub) => sub.id === row.subject_id)?.name ||
      '',
  }))
}
