import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import {
  SEATING_SHEET_NAME,
  buildSeatingExportFilename,
  buildSeatingExportRows,
  parseSeatingAoa,
  readSeatingExcelAoa,
} from './excelSchema'
import type { SeatedStudent } from './types'

function makeSeated(): SeatedStudent[] {
  return [
    { student_id: 1, student_name: '张三', seat_row: 1, seat_column: 2 },
    { student_id: 2, student_name: '李四', seat_row: 3, seat_column: 1 },
    { student_id: 3, student_name: '王五', seat_row: 6, seat_column: 5 },
  ]
}

describe('seating excelSchema', () => {
  it('builds legacy AOA layout with header columns and 第N行 labels', () => {
    const aoa = buildSeatingExportRows({ rowCount: 6, columnCount: 8, seated: makeSeated() })
    expect(aoa).toHaveLength(7)
    expect(aoa[0]).toEqual(['', '第1列', '第2列', '第3列', '第4列', '第5列', '第6列', '第7列', '第8列'])
    expect(aoa[1]).toEqual(['第1行', '', '张三', '', '', '', '', '', ''])
    expect(aoa[3]).toEqual(['第3行', '李四', '', '', '', '', '', '', ''])
    expect(aoa[6]).toEqual(['第6行', '', '', '', '', '王五', '', '', ''])
  })

  it('formats export filename with date and keeps legacy sheet name', () => {
    expect(buildSeatingExportFilename('2026-12-29')).toBe('座位表_2026-12-29.xlsx')
    expect(SEATING_SHEET_NAME).toBe('座位表')
  })

  it('roundtrips export AOA back to legacy occupied matrix with linked student IDs', () => {
    const seated = makeSeated()
    const aoa = buildSeatingExportRows({ rowCount: 6, columnCount: 8, seated })
    const parsed = parseSeatingAoa(aoa, { 张三: 1, 李四: 2, 王五: 3 })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok || parsed.mode !== 'grid') return
    expect(parsed.rowCount).toBe(6)
    // Legacy infers columnCount from rightmost non-empty student column (5), clamped to >=4.
    expect(parsed.columnCount).toBe(5)
    expect(parsed.seated).toEqual(seated)
    expect(parsed.unseated).toEqual([])
    expect(parsed.totalCount).toBe(3)
    expect(parsed.linkedCount).toBe(3)
    expect(parsed.outOfRangeCount).toBe(0)
  })

  it('roundtrips real xlsx binary File through readSeatingExcelAoa and parseSeatingAoa', async () => {
    const seated = makeSeated()
    const aoa = buildSeatingExportRows({ rowCount: 6, columnCount: 7, seated })
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, SEATING_SHEET_NAME)
    const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    const file = new File([bytes], '座位表_2026-12-29.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const readAoa = await readSeatingExcelAoa(file)
    const parsed = parseSeatingAoa(readAoa, { 张三: 101 })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok || parsed.mode !== 'grid') return
    expect(parsed.rowCount).toBe(6)
    // Legacy infers columnCount from rightmost non-empty student column (5), not trailing blank headers.
    expect(parsed.columnCount).toBe(5)
    expect(parsed.seated).toEqual([
      { student_id: 101, student_name: '张三', seat_row: 1, seat_column: 2 },
      { student_id: null, student_name: '李四', seat_row: 3, seat_column: 1 },
      { student_id: null, student_name: '王五', seat_row: 6, seat_column: 5 },
    ])
  })

  it('clamps oversized grid dimensions to 4-12 / 4-16 and sends overflow entries to unseated', () => {
    const aoa: unknown[][] = [
      ['', '第1列', '第2列'],
      ['第1行', 'A', ''],
      ['第20行', '', 'B'],
      ['第14行', 'C', ''],
    ]
    // B at row 20, C at row 14; add a wide row at row 2 col 20
    aoa.push(Array.from({ length: 21 }, (_, idx) => (idx === 0 ? '第2行' : idx === 20 ? 'D' : '')))
    const parsed = parseSeatingAoa(aoa, { A: 1 })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok || parsed.mode !== 'grid') return
    expect(parsed.rowCount).toBe(12)
    expect(parsed.columnCount).toBe(16)
    expect(parsed.seated).toEqual([{ student_id: 1, student_name: 'A', seat_row: 1, seat_column: 1 }])
    expect(parsed.unseated.map((s) => s.student_name).sort()).toEqual(['B', 'C', 'D'])
    expect(parsed.outOfRangeCount).toBe(3)
    expect(parsed.linkedCount).toBe(1)
  })

  it('clamps undersized grid dimensions up to minimum 4 rows and 4 columns', () => {
    const parsed = parseSeatingAoa([['第1行', 'A']], {})
    expect(parsed.ok).toBe(true)
    if (!parsed.ok || parsed.mode !== 'grid') return
    expect(parsed.rowCount).toBe(4)
    expect(parsed.columnCount).toBe(4)
    expect(parsed.linkedCount).toBe(0)
    expect(parsed.seated[0].student_id).toBeNull()
  })

  it('deduplicates names in grid mode keeping first occurrence', () => {
    const parsed = parseSeatingAoa(
      [
        ['', '第1列', '第2列'],
        ['第1行', 'A', 'A'],
        ['第2行', 'A', 'B'],
      ],
      { A: 9, B: 8 },
    )
    expect(parsed.ok).toBe(true)
    if (!parsed.ok || parsed.mode !== 'grid') return
    expect(parsed.seated).toEqual([
      { student_id: 9, student_name: 'A', seat_row: 1, seat_column: 1 },
      { student_id: 8, student_name: 'B', seat_row: 2, seat_column: 2 },
    ])
  })

  it('parses simple name list mode skipping headers once, deduping and dropping blanks', () => {
    for (const header of ['姓名', '学生姓名', '名字']) {
      const parsed = parseSeatingAoa(
        [[header], ['张三'], [''], ['张三'], [' 李四 '], ['王五']],
        { 张三: 1, 李四: 2 },
      )
      expect(parsed.ok).toBe(true)
      if (!parsed.ok || parsed.mode !== 'list') return
      expect(parsed.seated).toEqual([])
      expect(parsed.unseated).toEqual([
        { student_id: 1, student_name: '张三' },
        { student_id: 2, student_name: '李四' },
        { student_id: null, student_name: '王五' },
      ])
      expect(parsed.totalCount).toBe(3)
      expect(parsed.linkedCount).toBe(2)
    }
  })

  it('parses headerless single-column lists and skips protocol headers only on the first row', () => {
    const parsed = parseSeatingAoa([['张三'], ['李四'], ['姓名'], ['王五']], {})
    expect(parsed.ok).toBe(true)
    if (!parsed.ok || parsed.mode !== 'list') return
    expect(parsed.unseated.map((s) => s.student_name)).toEqual(['张三', '李四', '姓名', '王五'])
  })

  it('rejects grid with duplicate row labels colliding on same seat coordinate, allows non-overlapping cells', () => {
    const conflicting = parseSeatingAoa(
      [
        ['', '第1列', '第2列'],
        ['第1行', '张三', '李四'],
        ['第2行', '', ''],
        ['第1行', '王五', '赵六'],
      ],
      { 张三: 1, 李四: 2, 王五: 3, 赵六: 4 },
    )
    expect(conflicting).toEqual({ ok: false, error: 'duplicateSeat' })

    // Same row label repeated but at non-overlapping columns -> distinct (seat_row, seat_column).
    const nonOverlapping = parseSeatingAoa(
      [
        ['第1行', '张三', ''],
        ['第1行', '', '李四'],
      ],
      { 张三: 1, 李四: 2 },
    )
    expect(nonOverlapping.ok).toBe(true)
    if (!nonOverlapping.ok || nonOverlapping.mode !== 'grid') return
    expect(nonOverlapping.seated).toEqual([
      { student_id: 1, student_name: '张三', seat_row: 1, seat_column: 1 },
      { student_id: 2, student_name: '李四', seat_row: 1, seat_column: 2 },
    ])
  })

  it('returns structured error codes for null sheet, empty data and nameless grids', () => {
    expect(parseSeatingAoa(null, {})).toEqual({ ok: false, error: 'noSheet' })
    expect(parseSeatingAoa([], {})).toEqual({ ok: false, error: 'emptyFile' })
    expect(parseSeatingAoa([['第1行', ''], ['第2行', '  ']], {})).toEqual({
      ok: false,
      error: 'emptyGrid',
    })
    expect(parseSeatingAoa([['   '], [null, undefined]], {})).toEqual({
      ok: false,
      error: 'emptyList',
    })
  })
})
