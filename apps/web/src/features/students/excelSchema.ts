import * as XLSX from 'xlsx'
import type { FailedImportItem, Student } from './types'

// Excel protocol strings are fixed Chinese column headers / filenames / values,
// independent of UI locale (whitelisted in scripts/i18n_check.mjs).
export const STUDENT_IMPORT_HEADERS = [
  '姓名',
  '学号',
  '性别',
  '电话',
  '家长电话',
  '地址',
] as const

export const STUDENT_IMPORT_TEMPLATE_ROWS: unknown[][] = [
  [...STUDENT_IMPORT_HEADERS],
  ['张三', '001', '男', '13800138000', '13900139000', '北京市'],
  ['李四', '002', '女', '13800138001', '13900139001', '上海市'],
  ['王五', '003', '男', '13800138002', '13900139002', '广州市'],
]

export const STUDENT_IMPORT_TEMPLATE_FILENAME = '学生导入模板.xlsx'
export const STUDENT_IMPORT_SHEET_NAME = '学生信息'

export const STUDENT_EXPORT_HEADERS = [
  '姓名',
  '学号',
  '性别',
  '班级',
  '电话',
  '家长电话',
  '地址',
] as const

export const STUDENT_EXPORT_SHEET_NAME = '学生名单'

export const STUDENT_FAILED_EXPORT_HEADERS = [
  '行号',
  '姓名',
  '学号',
  '失败原因',
] as const

export const STUDENT_FAILED_EXPORT_FILENAME = '导入失败数据.xlsx'
export const STUDENT_FAILED_EXPORT_SHEET_NAME = '导入失败数据'

export interface ParsedImportStudent {
  row: number
  name: string
  student_no: string
  gender: 'male' | 'female'
  phone: string
  parent_phone: string
  address: string
}

export interface ParseExcelResult {
  rows: ParsedImportStudent[]
  missingHeaders: string[]
  empty: boolean
}

const REQUIRED_IMPORT_HEADERS = ['姓名', '学号'] as const

function cellText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value).trim()
}

export function parseExcelObjectRows(
  rawRows: Array<Record<string, unknown>>,
): ParseExcelResult {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { rows: [], missingHeaders: [], empty: true }
  }

  // Header keys come from the first data object produced by sheet_to_json,
  // matching the first-sheet header row convention of the legacy parser.
  const firstRow = rawRows[0] ?? {}
  const headerKeys = Object.keys(firstRow).map((key) => key.trim())
  const missingHeaders = REQUIRED_IMPORT_HEADERS.filter(
    (header) => !headerKeys.includes(header),
  )
  if (missingHeaders.length > 0) {
    return { rows: [], missingHeaders: [...missingHeaders], empty: false }
  }

  const rows: ParsedImportStudent[] = []
  rawRows.forEach((raw, index) => {
    const normalized: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(raw ?? {})) {
      normalized[key.trim()] = value
    }
    const isBlankRow = Object.values(normalized).every(
      (value) =>
        value === undefined || value === null || String(value).trim() === '',
    )
    if (isBlankRow) return

    rows.push({
      row: index + 2,
      name: cellText(normalized['姓名']),
      student_no: cellText(normalized['学号']),
      gender: cellText(normalized['性别']) === '女' ? 'female' : 'male',
      phone: cellText(normalized['电话']),
      parent_phone: cellText(normalized['家长电话']),
      address: cellText(normalized['地址']),
    })
  })

  return { rows, missingHeaders: [], empty: false }
}

function countReplacementChars(text: string): number {
  return (text.match(/\ufffd/g) ?? []).length
}

function countCjkChars(text: string): number {
  return (text.match(/[\u4e00-\u9fff]/g) ?? []).length
}

// CSV encoding sniffing: prefer UTF-8 unless decoding produced U+FFFD replacement
// characters and GBK yields fewer replacement chars (or equal count with more CJK).
// Strips UTF-8 BOM automatically via TextDecoder default (ignoreBOM: false).
function decodeCsvText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const utf8Text = new TextDecoder('utf-8').decode(bytes)
  if (!utf8Text.includes('\ufffd')) {
    return utf8Text
  }
  try {
    const gbkText = new TextDecoder('gbk').decode(bytes).replace(/^\uFEFF/, '')
    const utf8Bad = countReplacementChars(utf8Text)
    const gbkBad = countReplacementChars(gbkText)
    if (
      gbkBad < utf8Bad ||
      (gbkBad === utf8Bad && countCjkChars(gbkText) > countCjkChars(utf8Text))
    ) {
      return gbkText
    }
  } catch {
    // Fallback to UTF-8 text when GBK decoder is unavailable in the runtime.
  }
  return utf8Text
}

// Parse CSV as raw strings (raw: true in both read and sheet_to_json) so values like
// '001' keep leading zeros instead of being coerced to number 1. blankrows: true keeps
// physical line alignment so row = index + 2 matches the CSV line number after blank
// rows are filtered out by parseExcelObjectRows.
export function parseCsvImportBuffer(buffer: ArrayBuffer): ParseExcelResult {
  const text = decodeCsvText(buffer)
  const workbook = XLSX.read(text, { type: 'string', raw: true })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) {
    return { rows: [], missingHeaders: [], empty: true }
  }
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    workbook.Sheets[sheetName],
    { defval: '', raw: true, blankrows: true },
  )
  return parseExcelObjectRows(rawRows)
}

// Modern browsers implement Blob/File.arrayBuffer(); jsdom 25 does not, so fall
// back to FileReader (same approach as shared readExcelRows) when absent.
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

export async function readCsvImportFile(file: File): Promise<ParseExcelResult> {
  const buffer = await readFileArrayBuffer(file)
  return parseCsvImportBuffer(buffer)
}

export function buildBatchImportPayload(
  parsed: ParsedImportStudent[],
  classId: number,
) {
  return {
    students: parsed.map((student) => ({
      ...student,
      class_id: classId,
    })),
  }
}

export function buildStudentExportRows(students: Student[]): unknown[][] {
  const rows: unknown[][] = [[...STUDENT_EXPORT_HEADERS]]
  for (const s of students) {
    rows.push([
      s.name || '',
      s.student_no || '',
      s.gender === 'male' ? '男' : s.gender === 'female' ? '女' : '',
      s.class_name || '',
      s.phone || '',
      s.parent_phone || '',
      s.address || '',
    ])
  }
  return rows
}

export function studentExportFilename(date: Date = new Date()): string {
  const timestamp = date.toISOString().slice(0, 10)
  return `学生名单_${timestamp}.xlsx`
}

export function buildFailedExportRows(
  failedData: FailedImportItem[],
): unknown[][] {
  return [
    [...STUDENT_FAILED_EXPORT_HEADERS],
    ...failedData.map((item) => [
      item.row,
      item.name,
      item.student_no,
      item.error,
    ]),
  ]
}
