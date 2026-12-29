import * as XLSX from 'xlsx'
import { readExcelRows } from '@teacher-desk/shared'
import type { ScoreRecord, SubjectOption } from './types'

// Excel protocol strings are fixed Chinese column headers / sheet names / filenames,
// independent of UI locale (whitelisted by filename in scripts/i18n_check.mjs).
export const SCORE_STUDENT_NO_HEADER = '学号'
export const SCORE_IMPORT_SHEET_NAME = '成绩信息'
export const SCORE_EXPORT_HEADERS = [
  '学生姓名',
  '科目',
  '成绩',
  '考试类型',
  '考试日期',
  '学期',
] as const
export const SCORE_EXPORT_SHEET_NAME = '成绩单'

export type ScoreParseFailureReason =
  | 'missing_no_column'
  | 'no_matched_subjects'
  | 'no_data'

export interface ParsedScoreRow {
  student_no: string
  subject_id: number
  subject_name: string
  score: number
}

export interface ScoreParseResult {
  ok: boolean
  reason: ScoreParseFailureReason | null
  scoreList: ParsedScoreRow[]
  previewText: string
  rowCount: number
  matchedSubjectNames: string[]
}

function failure(reason: ScoreParseFailureReason): ScoreParseResult {
  return {
    ok: false,
    reason,
    scoreList: [],
    previewText: '',
    rowCount: 0,
    matchedSubjectNames: [],
  }
}

function cellText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value).trim()
}

function rawCellString(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value)
}

function isBlankRowValues(values: Iterable<unknown>): boolean {
  for (const value of values) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return false
    }
  }
  return true
}

export function buildScoreTemplateRows(
  scoreSubjects: ReadonlyArray<{ name: string }>,
): string[][] {
  const names = scoreSubjects.map((s) => s.name)
  return [
    [SCORE_STUDENT_NO_HEADER, ...names],
    ['1', ...names.map(() => '')],
    ['2', ...names.map(() => '')],
  ]
}

export function scoreImportTemplateFilename(className: string | number): string {
  return `成绩导入模板_${className}.xlsx`
}

export function scoreExportFilename(date: Date = new Date()): string {
  return `成绩单_${date.toISOString().slice(0, 10)}.xlsx`
}

export function buildScoreExportRows(rows: ReadonlyArray<ScoreRecord>): unknown[][] {
  const result: unknown[][] = [[...SCORE_EXPORT_HEADERS]]
  for (const s of rows) {
    result.push([
      s.student_name || '',
      s.subject_name || '',
      s.score ?? '',
      s.exam_type || '',
      s.exam_date ? String(s.exam_date).slice(0, 10) : '',
      s.semester || '',
    ])
  }
  return result
}

interface SubjectColumnMatch {
  name: string
  subject_id: number
}

function matchSubjectColumns(
  headerNames: string[],
  scoreSubjects: ReadonlyArray<SubjectOption>,
): SubjectColumnMatch[] {
  const matches: SubjectColumnMatch[] = []
  const seenHeaders = new Set<string>()
  for (const key of headerNames) {
    if (!key || key === SCORE_STUDENT_NO_HEADER || seenHeaders.has(key)) continue
    seenHeaders.add(key)
    const subject = scoreSubjects.find((s) => s.name === key)
    if (subject) matches.push({ name: subject.name, subject_id: subject.id })
  }
  return matches
}

function buildResultFromRows(
  nonBlankRows: Array<Record<string, unknown>>,
  headerKeys: string[],
  scoreSubjects: ReadonlyArray<SubjectOption>,
): ScoreParseResult {
  if (nonBlankRows.length === 0) return failure('no_data')
  if (!headerKeys.includes(SCORE_STUDENT_NO_HEADER)) return failure('missing_no_column')

  const subjectColumns = matchSubjectColumns(headerKeys, scoreSubjects)
  const matchedSubjectNames = [...new Set(subjectColumns.map((c) => c.name))]
  if (subjectColumns.length === 0) {
    return {
      ...failure('no_matched_subjects'),
      matchedSubjectNames: [],
    }
  }

  const scoreList: ParsedScoreRow[] = []
  for (const row of nonBlankRows) {
    const studentNo = cellText(row[SCORE_STUDENT_NO_HEADER])
    if (!studentNo) continue
    for (const col of subjectColumns) {
      const cell = row[col.name]
      if (cell === undefined || cell === null || String(cell).trim() === '') continue
      const score = Number.parseFloat(String(cell))
      if (!Number.isNaN(score)) {
        scoreList.push({
          student_no: studentNo,
          subject_id: col.subject_id,
          subject_name: col.name,
          score,
        })
      }
    }
  }

  const previewText = nonBlankRows
    .map((row) => headerKeys.map((key) => rawCellString(row[key])).join(','))
    .join('\n')

  return {
    ok: true,
    reason: null,
    scoreList,
    previewText,
    rowCount: nonBlankRows.length,
    matchedSubjectNames,
  }
}

export function parseScoreObjectRows(
  rawRows: Array<Record<string, unknown>>,
  scoreSubjects: ReadonlyArray<SubjectOption>,
): ScoreParseResult {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return failure('no_data')

  const normalized = rawRows.map((raw) => {
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(raw ?? {})) {
      out[key.trim()] = value
    }
    return out
  })

  const headerKeys: string[] = []
  const seen = new Set<string>()
  for (const row of normalized) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key)
        headerKeys.push(key)
      }
    }
  }

  const nonBlank = normalized.filter((row) => !isBlankRowValues(Object.values(row)))
  return buildResultFromRows(nonBlank, headerKeys, scoreSubjects)
}

export function parseScoreAoARows(
  aoa: unknown[][],
  scoreSubjects: ReadonlyArray<SubjectOption>,
): ScoreParseResult {
  if (!Array.isArray(aoa) || aoa.length === 0 || !Array.isArray(aoa[0])) {
    return failure('no_data')
  }
  const rawHeader = aoa[0].map((h) => cellText(h))
  const headerKeys: string[] = []
  for (const key of rawHeader) {
    if (!headerKeys.includes(key)) headerKeys.push(key)
  }

  const nonBlank: Array<Record<string, unknown>> = []
  for (const row of aoa.slice(1)) {
    if (!Array.isArray(row) || isBlankRowValues(row)) continue
    const obj: Record<string, unknown> = {}
    for (let i = 0; i < rawHeader.length; i += 1) {
      const key = rawHeader[i]
      if (key && !(key in obj)) obj[key] = row[i]
    }
    nonBlank.push(obj)
  }
  return buildResultFromRows(nonBlank, headerKeys, scoreSubjects)
}

function decodeCsvText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  try {
    return new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, '')
  } catch {
    return new TextDecoder('gbk').decode(bytes).replace(/^\uFEFF/, '')
  }
}

function readFileArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer()
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (result !== null && typeof result !== 'string') {
        resolve(result)
      } else {
        reject(new Error('Failed to read CSV file'))
      }
    }
    reader.onerror = () => {
      reject(reader.error ?? new Error('Failed to read CSV file'))
    }
    reader.readAsArrayBuffer(file)
  })
}

function parseCsvBuffer(
  buffer: ArrayBuffer,
  scoreSubjects: ReadonlyArray<SubjectOption>,
): ScoreParseResult {
  const text = decodeCsvText(buffer)
  const workbook = XLSX.read(text, { type: 'string', raw: true })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) return failure('no_data')
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    workbook.Sheets[sheetName],
    { defval: '', raw: true, blankrows: true },
  )
  return parseScoreObjectRows(rawRows, scoreSubjects)
}

export async function readScoreImportFile(
  file: File,
  scoreSubjects: ReadonlyArray<SubjectOption>,
): Promise<ScoreParseResult> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.csv')) {
    const buffer = await readFileArrayBuffer(file)
    return parseCsvBuffer(buffer, scoreSubjects)
  }
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const rawRows = await readExcelRows(file)
    return parseScoreObjectRows(rawRows, scoreSubjects)
  }
  return failure('no_data')
}
