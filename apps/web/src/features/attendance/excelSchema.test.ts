import * as XLSX from 'xlsx'
import { describe, expect, it, vi } from 'vitest'
import { readExcelRows } from '@teacher-desk/shared'
import {
  ATTENDANCE_EXPORT_HEADERS,
  ATTENDANCE_EXPORT_SHEET_NAME,
  ATTENDANCE_EXPORT_STATUS_TEXT,
  ATTENDANCE_IMPORT_HEADERS,
  ATTENDANCE_IMPORT_REQUIRED_HEADERS,
  attendanceExportFilename,
  buildAttendanceExportRows,
  buildBatchImportPayload,
  decodeCsvText,
  dedupeAttendanceImportRows,
  mapAttendanceImportRows,
  mapImportStatus,
  normalizeImportDate,
  parseAttendanceImportFile,
  parseCsvRowsFromBuffer,
  readCsvImportRows,
} from './excelSchema'
import type { AttendanceRecord, StudentItem } from './types'

vi.mock('@teacher-desk/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/shared')>()
  return {
    ...actual,
    readExcelRows: vi.fn(actual.readExcelRows),
  }
})

// Real GBK-encoded bytes generated offline with Python codecs ('gbk'):
// 学号,日期,状态,备注\r\n001,2026-12-03,请假,病假\r\n002,2026-12-04,缺勤,\r\n
const GBK_CSV_HEX =
  'd1a7bac52cc8d5c6da2cd7b4ccac2cb1b8d7a20d0a3030312c323032362d31322d30332cc7ebbcd92cb2a1bcd90d0a3030322c323032362d31322d30342cc8b1c7da2c0d0a'

function hexToUint8Array(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

const roster: StudentItem[] = [
  { id: 1, name: '张三', student_no: '001', class_id: 1 },
  { id: 2, name: '李四', student_no: '002', class_id: 1 },
  { id: 3, name: '王五', student_no: '003', class_id: 2 },
]

describe('Excel/CSV protocol constants and field mappings', () => {
  it('keeps exact legacy export headers, sheet name and Chinese status labels', () => {
    expect(ATTENDANCE_EXPORT_HEADERS).toEqual(['学生姓名', '班级', '日期', '考勤状态', '备注'])
    expect(ATTENDANCE_EXPORT_SHEET_NAME).toBe('考勤记录')
    expect(ATTENDANCE_EXPORT_STATUS_TEXT).toEqual({
      present: '出勤',
      absent: '缺勤',
      late: '迟到',
      leave: '请假',
    })
    expect(ATTENDANCE_IMPORT_HEADERS).toEqual({
      studentNo: '学号',
      name: '姓名',
      date: '日期',
      status: '状态',
      remark: '备注',
    })
    expect(ATTENDANCE_IMPORT_REQUIRED_HEADERS).toEqual(['学号', '日期'])
  })

  it('maps Chinese, English enum and default empty status values and rejects unknown non-empty values', () => {
    expect(mapImportStatus('出勤')).toBe('present')
    expect(mapImportStatus('缺勤')).toBe('absent')
    expect(mapImportStatus('迟到')).toBe('late')
    expect(mapImportStatus('请假')).toBe('leave')
    expect(mapImportStatus('present')).toBe('present')
    expect(mapImportStatus('ABSENT')).toBe('absent')
    expect(mapImportStatus(' Late ')).toBe('late')
    expect(mapImportStatus('leave')).toBe('leave')
    expect(mapImportStatus('')).toBe('present')
    expect(mapImportStatus(null)).toBe('present')
    expect(mapImportStatus(undefined)).toBe('present')
    expect(mapImportStatus('未知状态')).toBeNull()
    expect(mapImportStatus('foo')).toBeNull()
  })

  it('normalizes ISO/date strings, slash dates and Excel serial numbers with overflow checks', () => {
    expect(normalizeImportDate('2026-12-03')).toBe('2026-12-03')
    expect(normalizeImportDate('2026/12/3')).toBe('2026-12-03')
    expect(normalizeImportDate('2026-12-03 08:00:00')).toBe('2026-12-03')
    expect(normalizeImportDate('2026-12-03T08:00:00')).toBe('2026-12-03')
    expect(normalizeImportDate(45292)).toBe('2024-01-01')
    expect(normalizeImportDate('45292')).toBe('2024-01-01')
    expect(normalizeImportDate('2026-02-30')).toBe('')
    expect(normalizeImportDate('')).toBe('')
    expect(normalizeImportDate('abc')).toBe('')
    expect(normalizeImportDate(null)).toBe('')
  })
})

describe('CSV parsing with UTF-8/GBK sniffing and leading-zero preservation', () => {
  it('keeps "001" as string from UTF-8 CSV via XLSX raw string mode (not XLSX Uint8Array read)', async () => {
    const csv = '学号,日期,状态,备注\r\n001,2026-12-01,迟到,堵车\r\n002,2026-12-02,出勤,\r\n'
    const file = new File([new TextEncoder().encode(csv)], 'utf8.csv', { type: 'text/csv' })
    const rawRows = await readCsvImportRows(file)
    expect(rawRows).toHaveLength(2)
    expect(rawRows[0]['学号']).toBe('001')
    expect(typeof rawRows[0]['学号']).toBe('string')

    const parsed = mapAttendanceImportRows(rawRows)
    expect(parsed.rows).toEqual([
      { row: 2, student_no: '001', date: '2026-12-01', status: 'late', remark: '堵车' },
      { row: 3, student_no: '002', date: '2026-12-02', status: 'present', remark: '' },
    ])
    expect(parsed.skipped).toEqual([])
  })

  it('decodes real GBK CSV bytes with Chinese headers intact and "001" leading zeros preserved', async () => {
    const bytes = hexToUint8Array(GBK_CSV_HEX)
    const text = decodeCsvText(bytes.buffer as ArrayBuffer)
    expect(text).toContain('学号,日期,状态,备注')
    expect(text).not.toContain('\ufffd')

    const rawRows = parseCsvRowsFromBuffer(bytes.buffer as ArrayBuffer)
    expect(rawRows[0]['学号']).toBe('001')
    expect(rawRows[0]['状态']).toBe('请假')
    expect(rawRows[0]['备注']).toBe('病假')
    expect(rawRows[1]['学号']).toBe('002')
    expect(rawRows[1]['状态']).toBe('缺勤')

    // jsdom File has no arrayBuffer(); readCsvImportRows must fall back to FileReader.
    const file = new File([bytes.buffer as ArrayBuffer], 'gbk.csv', { type: 'text/csv' })
    const fileRows = await readCsvImportRows(file)
    expect(fileRows[0]['学号']).toBe('001')
    expect(fileRows[0]['备注']).toBe('病假')
  })

  it('parseAttendanceImportFile branches .csv to local raw parser (never shared readExcelRows) and .xlsx to readExcelRows', async () => {
    const mockedRead = vi.mocked(readExcelRows)
    mockedRead.mockClear()

    const csv = '学号,日期,状态\r\n001,2026-12-01,请假\r\n'
    const csvResult = await parseAttendanceImportFile(new File([csv], 'DATA.CSV'), { classId: 1 })
    expect(mockedRead).not.toHaveBeenCalled()
    expect(csvResult.rows).toEqual([
      { row: 2, student_no: '001', date: '2026-12-01', status: 'leave', remark: '' },
    ])

    // Import uses protocol headers; build a real workbook with protocol headers and text student_no.
    const importSheet = XLSX.utils.aoa_to_sheet([
      ['学号', '日期', '状态', '备注'],
      ['001', '2026-12-05', '缺勤', '未请假'],
    ])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, importSheet, 'Sheet1')
    const xlsxBytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    const xlsxResult = await parseAttendanceImportFile(
      new File([xlsxBytes], 'import.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      { classId: 1 },
    )
    expect(mockedRead).toHaveBeenCalledTimes(1)
    expect(xlsxResult.rows).toEqual([
      { row: 2, student_no: '001', date: '2026-12-05', status: 'absent', remark: '未请假' },
    ])
  })
})

describe('import row validation, skipping, name/student_no matching and export rows', () => {
  it('reports missing required headers and empty input distinctly', () => {
    const missing = mapAttendanceImportRows([{ 状态: '出勤' }])
    expect(missing.missingHeaders).toEqual(['学号', '日期'])
    expect(missing.rows).toEqual([])

    const empty = mapAttendanceImportRows([])
    expect(empty.empty).toBe(true)
    expect(empty.rows).toEqual([])
  })

  it('skips invalid rows with row numbers and reason keys, keeps valid rows with 1-based Excel row index', () => {
    const raw = [
      { 学号: '001', 日期: '2026-12-01', 状态: '出勤', 备注: '好' },
      { 学号: '', 日期: '2026-12-01', 状态: '出勤', 备注: '' },
      { 学号: '002', 日期: '', 状态: '出勤', 备注: '' },
      { 学号: '002', 日期: '2026-02-30', 状态: '出勤', 备注: '' },
      { 学号: '002', 日期: '2026-12-02', 状态: '状态错误', 备注: '' },
      { 学号: '', 日期: '', 状态: '', 备注: '' },
    ]
    const result = mapAttendanceImportRows(raw)
    expect(result.empty).toBe(false)
    expect(result.rows).toEqual([
      { row: 2, student_no: '001', date: '2026-12-01', status: 'present', remark: '好' },
    ])
    expect(result.skipped).toEqual([
      { row: 3, student_no: '', reasonKey: 'importSkipMissingStudentNo', value: '' },
      { row: 4, student_no: '002', reasonKey: 'importSkipDateMissing', value: '002' },
      { row: 5, student_no: '002', reasonKey: 'importSkipDateInvalid', value: '2026-02-30' },
      { row: 6, student_no: '002', reasonKey: 'importSkipStatusInvalid', value: '状态错误' },
    ])
  })

  it('matches by student_no or unique name within selected class and flags name mismatch', () => {
    const raw = [
      { 姓名: '张三', 学号: '', 日期: '2026-12-01', 状态: '出勤' },
      { 姓名: '李四', 学号: '002', 日期: '2026-12-01', 状态: '迟到' },
      { 姓名: '张三', 学号: '002', 日期: '2026-12-01', 状态: '出勤' },
    ]
    const result = mapAttendanceImportRows(raw, { classId: 1, students: roster })
    expect(result.rows).toEqual([
      { row: 2, student_no: '001', date: '2026-12-01', status: 'present', remark: '' },
      { row: 3, student_no: '002', date: '2026-12-01', status: 'late', remark: '' },
    ])
    expect(result.skipped).toEqual([
      { row: 4, student_no: '002', reasonKey: 'importSkipNameMismatch', value: '张三' },
    ])
  })

  it('dedupes valid rows by student_no and normalized date using last-row-wins and mergedCount', () => {
    const result = dedupeAttendanceImportRows([
      { row: 2, student_no: '001', date: '2026-12-03', status: 'present', remark: '首行' },
      { row: 3, student_no: '002', date: '2026-12-03', status: 'present', remark: '' },
      { row: 4, student_no: '001', date: '2026-12-03', status: 'leave', remark: '末行覆盖' },
      { row: 5, student_no: '001', date: '2026-12-04', status: 'late', remark: '不同日保留' },
    ])
    expect(result.mergedCount).toBe(1)
    expect(result.rows).toEqual([
      { row: 4, student_no: '001', date: '2026-12-03', status: 'leave', remark: '末行覆盖' },
      { row: 3, student_no: '002', date: '2026-12-03', status: 'present', remark: '' },
      { row: 5, student_no: '001', date: '2026-12-04', status: 'late', remark: '不同日保留' },
    ])
    expect(dedupeAttendanceImportRows([])).toEqual({ rows: [], mergedCount: 0 })
  })

  it('builds /attendance/batch import body with class_id and strips helper fields', () => {
    const body = buildBatchImportPayload(
      [{ row: 2, student_no: '001', date: '2026-12-01', status: 'leave', remark: '事假' }],
      4,
    )
    expect(body).toEqual({
      attendances: [
        { student_no: '001', class_id: 4, date: '2026-12-01', status: 'leave', remark: '事假' },
      ],
    })
  })

  it('builds export rows with exact columns/order, Chinese status text, class_name fallback and date prefix', () => {
    const records: AttendanceRecord[] = [
      {
        id: 1,
        student_id: 10,
        class_id: 1,
        date: '2026-12-05T00:00:00',
        status: 'present',
        remark: null,
        student_name: '张三',
        class_name: null,
      },
      {
        id: 2,
        student_id: 11,
        class_id: 2,
        date: '2026-12-06T00:00:00',
        status: 'absent',
        remark: '旷课',
        student_name: '李四',
        class_name: '二班',
      },
    ]
    const rows = buildAttendanceExportRows(records, [{ id: 1, name: '一班' }])
    expect(rows).toEqual([
      ['学生姓名', '班级', '日期', '考勤状态', '备注'],
      ['张三', '一班', '2026-12-05', '出勤', ''],
      ['李四', '二班', '2026-12-06', '缺勤', '旷课'],
    ])
    expect(attendanceExportFilename(new Date('2026-12-29T05:00:00.000Z'))).toBe('考勤记录_2026-12-29.xlsx')
  })
})
