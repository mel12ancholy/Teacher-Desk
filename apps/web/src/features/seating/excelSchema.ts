import * as XLSX from 'xlsx'
import type { SeatedStudent, StudentRef } from './types'
import {
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  MIN_ROWS,
  clampColumnCount,
  clampRowCount,
} from './seatMatrix'

// Fixed Chinese Excel protocol headers, row labels, sheet name and filename prefix.
// Independent of UI locale; file basename excelSchema.ts is whitelisted in scripts/i18n_check.mjs.
export const SEATING_SHEET_NAME = '座位表'
export const SEATING_FILENAME_PREFIX = '座位表_'

const ROW_LABEL_PATTERN = /^第(\d+)行$/
const NAME_LIST_HEADERS = new Set(['姓名', '学生姓名', '名字'])

export type SeatingImportErrorCode =
  | 'noSheet'
  | 'emptyFile'
  | 'emptyGrid'
  | 'emptyList'
  | 'duplicateSeat'

export type ParseSeatingResult =
  | {
      ok: true
      mode: 'grid'
      rowCount: number
      columnCount: number
      seated: SeatedStudent[]
      unseated: StudentRef[]
      totalCount: number
      linkedCount: number
      outOfRangeCount: number
    }
  | {
      ok: true
      mode: 'list'
      seated: SeatedStudent[]
      unseated: StudentRef[]
      totalCount: number
      linkedCount: number
    }
  | {
      ok: false
      error: SeatingImportErrorCode
    }

function columnHeader(col: number): string {
  return `第${col}列`
}

function rowLabel(row: number): string {
  return `第${row}行`
}

export function buildSeatingExportRows(input: {
  rowCount: number
  columnCount: number
  seated: readonly SeatedStudent[]
}): unknown[][] {
  const rows: unknown[][] = [
    ['', ...Array.from({ length: input.columnCount }, (_, i) => columnHeader(i + 1))],
  ]
  for (let r = 1; r <= input.rowCount; r++) {
    const line: unknown[] = [rowLabel(r)]
    for (let c = 1; c <= input.columnCount; c++) {
      const found = input.seated.find((s) => s.seat_row === r && s.seat_column === c)
      line.push(found ? found.student_name : '')
    }
    rows.push(line)
  }
  return rows
}

export function buildSeatingExportFilename(dateStr: string): string {
  return `${SEATING_FILENAME_PREFIX}${dateStr}.xlsx`
}

function readFileBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer()
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result && typeof reader.result !== 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Failed to read seating file'))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read seating file'))
    reader.readAsArrayBuffer(file)
  })
}

export async function readSeatingExcelAoa(file: File): Promise<unknown[][] | null> {
  const buffer = await readFileBuffer(file)
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) return null
  const sheet = workbook.Sheets[sheetName]
  if (!sheet) return null
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 }) as unknown[][]
}

export function parseSeatingAoa(
  rows: unknown[][] | null,
  nameToId: Readonly<Record<string, number>>,
): ParseSeatingResult {
  if (rows === null) return { ok: false, error: 'noSheet' }
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: 'emptyFile' }

  const gridRows = rows.filter(
    (r) =>
      Array.isArray(r) &&
      r.length > 0 &&
      ROW_LABEL_PATTERN.test(String(r[0] ?? '').trim()),
  )

  if (gridRows.length > 0) {
    const entries: { row: number; col: number; name: string }[] = []
    const seen = new Set<string>()
    let maxRow = 0
    let maxCol = 0

    for (const row of gridRows) {
      const match = ROW_LABEL_PATTERN.exec(String(row[0]).trim())
      if (!match) continue
      const r = Number.parseInt(match[1], 10)
      if (!Number.isFinite(r) || r <= 0) continue
      maxRow = Math.max(maxRow, r)
      for (let c = 1; c < row.length; c++) {
        const raw = row[c]
        const name = raw !== null && raw !== undefined ? String(raw).trim() : ''
        if (!name || seen.has(name)) continue
        seen.add(name)
        maxCol = Math.max(maxCol, c)
        entries.push({ row: r, col: c, name })
      }
    }

    if (entries.length === 0) return { ok: false, error: 'emptyGrid' }

    const rowCount = clampRowCount(maxRow)
    const columnCount = clampColumnCount(maxCol)
    const seated: SeatedStudent[] = []
    const unseated: StudentRef[] = []
    const occupiedCoords = new Set<string>()

    for (const entry of entries) {
      const ref: StudentRef = {
        student_id: nameToId[entry.name] ?? null,
        student_name: entry.name,
      }
      if (entry.row <= rowCount && entry.col <= columnCount) {
        const coordKey = `${entry.row}:${entry.col}`
        if (occupiedCoords.has(coordKey)) {
          return { ok: false, error: 'duplicateSeat' }
        }
        occupiedCoords.add(coordKey)
        seated.push({ ...ref, seat_row: entry.row, seat_column: entry.col })
      } else {
        unseated.push(ref)
      }
    }

    return {
      ok: true,
      mode: 'grid',
      rowCount: Math.min(Math.max(rowCount, MIN_ROWS), MAX_ROWS),
      columnCount: Math.min(Math.max(columnCount, MIN_COLUMNS), MAX_COLUMNS),
      seated,
      unseated,
      totalCount: entries.length,
      linkedCount: entries.filter((e) => nameToId[e.name] != null).length,
      outOfRangeCount: unseated.length,
    }
  }

  const names: string[] = []
  const seen = new Set<string>()
  let headerSkipped = false
  for (const row of rows) {
    if (!Array.isArray(row)) continue
    const cell = row.find((c) => c !== null && c !== undefined && String(c).trim() !== '')
    const name = cell !== undefined && cell !== null ? String(cell).trim() : ''
    if (!name) continue
    if (!headerSkipped && NAME_LIST_HEADERS.has(name)) {
      headerSkipped = true
      continue
    }
    headerSkipped = true
    if (seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }

  if (names.length === 0) return { ok: false, error: 'emptyList' }

  const unseated: StudentRef[] = names.map((name) => ({
    student_id: nameToId[name] ?? null,
    student_name: name,
  }))

  return {
    ok: true,
    mode: 'list',
    seated: [],
    unseated,
    totalCount: names.length,
    linkedCount: names.filter((n) => nameToId[n] != null).length,
  }
}
