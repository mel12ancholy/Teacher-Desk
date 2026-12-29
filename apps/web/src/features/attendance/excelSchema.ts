import * as XLSX from 'xlsx'
import { readExcelRows } from '@teacher-desk/shared'
import { extractDateKey } from './calendar'
import { isAttendanceStatus } from './logic'
import type {
  AttendanceRecord,
  AttendanceStatus,
  BatchAttendanceBody,
  ClassItem,
  StudentItem,
} from './types'

// Protocol strings below are fixed legacy spreadsheet headers/sheet names/filenames/status labels,
// independent of UI locale. File name `excelSchema.ts` is exempted by scripts/i18n_check.mjs.

export const ATTENDANCE_EXPORT_HEADERS = ['学生姓名', '班级', '日期', '考勤状态', '备注'] as const
export const ATTENDANCE_EXPORT_SHEET_NAME = '考勤记录'
export const ATTENDANCE_EXPORT_STATUS_TEXT: Record<AttendanceStatus, string> = {
  present: '出勤',
  absent: '缺勤',
  late: '迟到',
  leave: '请假',
}
export const ATTENDANCE_IMPORT_HEADERS = {
  studentNo: '学号',
  name: '姓名',
  date: '日期',
  status: '状态',
  remark: '备注',
} as const
export const ATTENDANCE_IMPORT_REQUIRED_HEADERS = ['学号', '日期'] as const

const H = ATTENDANCE_IMPORT_HEADERS

export type ImportSkipReasonKey =
  | 'importSkipMissingStudentNo'
  | 'importSkipDateMissing'
  | 'importSkipDateInvalid'
  | 'importSkipStatusInvalid'
  | 'importSkipNameMismatch'

export interface ParsedAttendanceImportRow {
  row: number
  student_no: string
  date: string
  status: AttendanceStatus
  remark: string
}

export interface SkippedImportRow {
  row: number
  student_no: string
  reasonKey: ImportSkipReasonKey
  value: string
}

export interface AttendanceImportParseResult {
  rows: ParsedAttendanceImportRow[]
  skipped: SkippedImportRow[]
  missingHeaders: string[]
  empty: boolean
}

function cellText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value).trim()
}

const CHINESE_STATUS_MAP: Record<string, AttendanceStatus> = {
  出勤: 'present',
  缺勤: 'absent',
  迟到: 'late',
  请假: 'leave',
}

export function mapImportStatus(value: unknown): AttendanceStatus | null {
  if (value === undefined || value === null) return 'present'
  const text = String(value).trim()
  if (!text) return 'present'
  if (Object.prototype.hasOwnProperty.call(CHINESE_STATUS_MAP, text)) {
    return CHINESE_STATUS_MAP[text]
  }
  const lower = text.toLowerCase()
  if (isAttendanceStatus(lower)) return lower
  return null
}

function excelSerialToDateKey(serial: number): string {
  if (!Number.isFinite(serial) || serial <= 0 || serial > 2958465) return ''
  const wholeDays = Math.floor(serial)
  const ms = Date.UTC(1899, 11, 30) + wholeDays * 86400000
  const d = new Date(ms)
  const year = d.getUTCFullYear()
  const month = d.getUTCMonth() + 1
  const day = d.getUTCDate()
  if (year < 1900 || year > 9999) return ''
  const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return extractDateKey(key)
}

export function normalizeImportDate(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'number') return excelSerialToDateKey(value)
  const text = String(value).trim()
  if (!text) return ''
  const fromPrefix = extractDateKey(text)
  if (fromPrefix) return fromPrefix
  if (/^\d{1,5}(?:\.\d+)?$/.test(text)) {
    return excelSerialToDateKey(Number(text))
  }
  return ''
}

function countReplacementChars(text: string): number {
  return (text.match(/\ufffd/g) ?? []).length
}

function countCjkChars(text: string): number {
  return (text.match(/[\u4e00-\u9fff]/g) ?? []).length
}

// UTF-8 first; fall back to GBK when UTF-8 produced U+FFFD and GBK yields fewer replacement
// characters (or equal count with more CJK characters). Strips BOM via TextDecoder default.
export function decodeCsvText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const utf8Text = new TextDecoder('utf-8').decode(bytes)
  if (!utf8Text.includes('\ufffd')) return utf8Text
  try {
    const gbkText = new TextDecoder('gbk').decode(bytes).replace(/^\uFEFF/, '')
    const utf8Bad = countReplacementChars(utf8Text)
    const gbkBad = countReplacementChars(gbkText)
    if (gbkBad < utf8Bad || (gbkBad === utf8Bad && countCjkChars(gbkText) > countCjkChars(utf8Text))) {
      return gbkText
    }
  } catch {
    // Fall back to UTF-8 when GBK decoder is unavailable in the runtime.
  }
  return utf8Text
}

// Parse CSV text via SheetJS string mode with raw:true so '001' is NOT coerced to number 1.
// blankrows:true preserves physical line numbers (Excel row = index + 2); blank rows are skipped later.
export function parseCsvRowsFromBuffer(buffer: ArrayBuffer): Array<Record<string, unknown>> {
  const text = decodeCsvText(buffer)
  const workbook = XLSX.read(text, { type: 'string', raw: true })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName || !workbook.Sheets[sheetName]) return []
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
    defval: '',
    raw: true,
    blankrows: true,
  })
}

function readFileArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer()
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (result !== null && typeof result !== 'string') resolve(result)
      else reject(new Error('Failed to read CSV file'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read CSV file'))
    reader.readAsArrayBuffer(file)
  })
}

export async function readCsvImportRows(file: File): Promise<Array<Record<string, unknown>>> {
  const buffer = await readFileArrayBuffer(file)
  return parseCsvRowsFromBuffer(buffer)
}

export async function parseAttendanceImportFile(
  file: File,
  options?: { classId?: number | null; students?: StudentItem[] },
): Promise<AttendanceImportParseResult> {
  const isCsv = file.name.toLowerCase().endsWith('.csv')
  const rawRows = isCsv ? await readCsvImportRows(file) : await readExcelRows(file)
  return mapAttendanceImportRows(rawRows, options)
}

export function mapAttendanceImportRows(
  rawRows: Array<Record<string, unknown>>,
  options?: { classId?: number | null; students?: StudentItem[] },
): AttendanceImportParseResult {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { rows: [], skipped: [], missingHeaders: [], empty: true }
  }

  const headerKeys = new Set<string>()
  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue
    for (const key of Object.keys(row)) headerKeys.add(key.trim())
    break
  }
  const missingHeaders = (ATTENDANCE_IMPORT_REQUIRED_HEADERS as readonly string[]).filter(
    (header) => !headerKeys.has(header),
  )
  if (missingHeaders.length > 0) {
    return { rows: [], skipped: [], missingHeaders, empty: false }
  }

  const scopeStudents = options?.students
    ? options.classId !== null && options.classId !== undefined
      ? options.students.filter((s) => s.class_id === options.classId)
      : options.students
    : []

  const rows: ParsedAttendanceImportRow[] = []
  const skipped: SkippedImportRow[] = []

  rawRows.forEach((raw, index) => {
    const excelRow = index + 2
    const normalized: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(raw ?? {})) {
      normalized[key.trim()] = value
    }
    const isBlankRow = Object.values(normalized).every((value) => cellText(value) === '')
    if (isBlankRow) return

    const rawStudentNo = cellText(normalized[H.studentNo])
    const name = cellText(normalized[H.name])
    const dateValue = normalized[H.date]
    const dateText = cellText(dateValue)
    const statusValue = normalized[H.status]
    const remark = cellText(normalized[H.remark])

    let studentNo = rawStudentNo
    if (!studentNo && name && options?.students) {
      const byName = scopeStudents.filter((s) => s.name === name)
      if (byName.length === 1) studentNo = String(byName[0].student_no)
    }

    if (!studentNo) {
      skipped.push({
        row: excelRow,
        student_no: '',
        reasonKey: 'importSkipMissingStudentNo',
        value: '',
      })
      return
    }

    if (name && options?.students) {
      const matchedStudent = scopeStudents.find((s) => String(s.student_no) === studentNo)
      if (matchedStudent && matchedStudent.name !== name) {
        skipped.push({
          row: excelRow,
          student_no: studentNo,
          reasonKey: 'importSkipNameMismatch',
          value: name,
        })
        return
      }
    }

    if (!dateText) {
      skipped.push({
        row: excelRow,
        student_no: studentNo,
        reasonKey: 'importSkipDateMissing',
        value: studentNo,
      })
      return
    }
    const date = normalizeImportDate(dateValue)
    if (!date) {
      skipped.push({
        row: excelRow,
        student_no: studentNo,
        reasonKey: 'importSkipDateInvalid',
        value: dateText,
      })
      return
    }

    const status = mapImportStatus(statusValue)
    if (!status) {
      skipped.push({
        row: excelRow,
        student_no: studentNo,
        reasonKey: 'importSkipStatusInvalid',
        value: cellText(statusValue),
      })
      return
    }

    rows.push({ row: excelRow, student_no: studentNo, date, status, remark })
  })

  return { rows, skipped, missingHeaders: [], empty: false }
}

export function dedupeAttendanceImportRows(items: ParsedAttendanceImportRow[]): {
  rows: ParsedAttendanceImportRow[]
  mergedCount: number
} {
  const out: ParsedAttendanceImportRow[] = []
  const indexByKey = new Map<string, number>()
  let mergedCount = 0
  for (const item of items ?? []) {
    const key = `${item.student_no}|${item.date}`
    const existingIndex = indexByKey.get(key)
    if (existingIndex === undefined) {
      indexByKey.set(key, out.length)
      out.push({ ...item })
    } else {
      // Last row wins for content and physical Excel row reference; position of first occurrence kept.
      out[existingIndex] = { ...item }
      mergedCount += 1
    }
  }
  return { rows: out, mergedCount }
}

export function buildBatchImportPayload(
  items: ParsedAttendanceImportRow[],
  classId: number,
): BatchAttendanceBody {
  return {
    attendances: items.map((item) => ({
      student_no: item.student_no,
      class_id: classId,
      date: item.date,
      status: item.status,
      remark: item.remark || '',
    })),
  }
}

export function buildAttendanceExportRows(
  records: AttendanceRecord[],
  classes?: ClassItem[],
): unknown[][] {
  const classNames = new Map<number, string>((classes ?? []).map((c) => [c.id, c.name]))
  const out: unknown[][] = [[...ATTENDANCE_EXPORT_HEADERS]]
  for (const record of records ?? []) {
    const statusText = isAttendanceStatus(record.status)
      ? ATTENDANCE_EXPORT_STATUS_TEXT[record.status]
      : String(record.status ?? '')
    out.push([
      record.student_name || '',
      record.class_name || classNames.get(record.class_id) || '',
      extractDateKey(record.date),
      statusText,
      record.remark || '',
    ])
  }
  return out
}

export function attendanceExportFilename(date: Date = new Date()): string {
  return `考勤记录_${date.toISOString().slice(0, 10)}.xlsx`
}
