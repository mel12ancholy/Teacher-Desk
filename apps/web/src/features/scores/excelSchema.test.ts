import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  SCORE_EXPORT_HEADERS,
  SCORE_EXPORT_SHEET_NAME,
  SCORE_IMPORT_SHEET_NAME,
  SCORE_STUDENT_NO_HEADER,
  buildScoreExportRows,
  buildScoreTemplateRows,
  parseScoreAoARows,
  parseScoreObjectRows,
  readScoreImportFile,
  scoreExportFilename,
  scoreImportTemplateFilename,
} from './excelSchema'

const scoreSubjects = [
  { id: 11, name: '语文', full_score: 100 },
  { id: 12, name: '数学', full_score: 120 },
]

function makeXlsxFile(aoa: unknown[][], name = 'scores.xlsx'): File {
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  return new File([out], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

// GBK bytes for:
// 学号,语文,数学\r\n
// 001,88,99\r\n
// Pre-encoded via iconv-lite (GBK), verified with TextDecoder('gbk') round-trip.
const GBK_CSV_BYTES = new Uint8Array([
  209, 167, 186, 197, 44, 211, 239, 206, 196, 44, 202, 253, 209, 167, 13, 10, 48, 48, 49, 44, 56, 56,
  44, 57, 57, 13, 10,
])

describe('scores excelSchema protocol and parsing', () => {
  it('template columns are 学号 + class score subjects, with legacy sample rows and sheet/filename', () => {
    const rows = buildScoreTemplateRows(scoreSubjects)
    expect(SCORE_STUDENT_NO_HEADER).toBe('学号')
    expect(rows).toEqual([
      ['学号', '语文', '数学'],
      ['1', '', ''],
      ['2', '', ''],
    ])
    expect(SCORE_IMPORT_SHEET_NAME).toBe('成绩信息')
    expect(scoreImportTemplateFilename('高一(1)班')).toBe('成绩导入模板_高一(1)班.xlsx')
    expect(scoreImportTemplateFilename(7)).toBe('成绩导入模板_7.xlsx')
  })

  it('export columns, sheet name, filename and rows match legacy export (date sliced, score 0 kept)', () => {
    expect(SCORE_EXPORT_HEADERS).toEqual(['学生姓名', '科目', '成绩', '考试类型', '考试日期', '学期'])
    expect(SCORE_EXPORT_SHEET_NAME).toBe('成绩单')
    expect(scoreExportFilename(new Date('2026-12-29T08:00:00.000Z'))).toBe('成绩单_2026-12-29.xlsx')

    const rows = buildScoreExportRows([
      {
        id: 1,
        student_id: 1,
        subject_id: 11,
        class_id: 1,
        student_name: '张三',
        subject_name: '语文',
        score: 0,
        exam_type: '期中考试',
        exam_date: '2026-10-15T00:00:00',
        semester: '2026-2',
      },
      {
        id: 2,
        student_id: 2,
        subject_id: 12,
        class_id: 1,
        student_name: '李四',
        subject_name: '数学',
        score: 119.5,
        exam_type: '月考',
        exam_date: null,
        semester: '2026-2',
      },
    ])
    expect(rows).toEqual([
      ['学生姓名', '科目', '成绩', '考试类型', '考试日期', '学期'],
      ['张三', '语文', 0, '期中考试', '2026-10-15', '2026-2'],
      ['李四', '数学', 119.5, '月考', '', '2026-2'],
    ])
  })

  it('object-row mapping (.xlsx via readExcelRows shape) ignores non-score columns and grade columns', () => {
    const rawRows = [
      {
        学号: '001',
        姓名: '张三',
        语文: '85.5',
        语等: 'A',
        数学: 95,
        总分: 180,
        总等: 'A',
        综: '优',
      },
      {
        学号: '002',
        姓名: '李四',
        语文: '',
        语等: '',
        数学: '100',
        总分: 100,
        总等: 'A',
        综: '良',
      },
      {
        学号: '',
        姓名: '',
        语文: '',
        数学: '',
      },
      {
        学号: ' 003 ',
        姓名: '王五',
        语文: 'abc',
        数学: 110,
      },
    ]
    const parsed = parseScoreObjectRows(rawRows, scoreSubjects)
    expect(parsed.ok).toBe(true)
    expect(parsed.reason).toBeNull()
    expect(parsed.rowCount).toBe(3)
    expect(parsed.matchedSubjectNames).toEqual(['语文', '数学'])
    expect(parsed.scoreList).toEqual([
      { student_no: '001', subject_id: 11, subject_name: '语文', score: 85.5 },
      { student_no: '001', subject_id: 12, subject_name: '数学', score: 95 },
      { student_no: '002', subject_id: 12, subject_name: '数学', score: 100 },
      { student_no: '003', subject_id: 12, subject_name: '数学', score: 110 },
    ])
    expect(parsed.previewText.length).toBeGreaterThan(0)
  })

  it('AOA mapping uses positional index and detects missing 学号 / unmatched subject columns / empty data', () => {
    const aoa = [
      [' 学号 ', '姓名', '数学', '语文', '语文等'],
      ['01', '张三', 88, 76, 'A'],
      [null, null, null, null, null],
    ]
    const ok = parseScoreAoARows(aoa, scoreSubjects)
    expect(ok.ok).toBe(true)
    expect(ok.rowCount).toBe(1)
    expect(ok.scoreList).toEqual([
      { student_no: '01', subject_id: 12, subject_name: '数学', score: 88 },
      { student_no: '01', subject_id: 11, subject_name: '语文', score: 76 },
    ])

    const missingNo = parseScoreAoARows(
      [
        ['姓名', '语文'],
        ['张三', 80],
      ],
      scoreSubjects,
    )
    expect(missingNo.ok).toBe(false)
    expect(missingNo.reason).toBe('missing_no_column')
    expect(missingNo.scoreList).toEqual([])

    const noSubjectMatch = parseScoreAoARows(
      [
        ['学号', '体育', '总分'],
        ['01', 60, 60],
      ],
      scoreSubjects,
    )
    expect(noSubjectMatch.ok).toBe(false)
    expect(noSubjectMatch.reason).toBe('no_matched_subjects')

    expect(parseScoreAoARows([], scoreSubjects).reason).toBe('no_data')
    expect(parseScoreAoARows([['学号', '语文']], scoreSubjects).reason).toBe('no_data')
    expect(parseScoreObjectRows([], scoreSubjects).reason).toBe('no_data')
  })

  it('object-row mapping reports missing 学号 and no matched subject columns explicitly', () => {
    expect(parseScoreObjectRows([{ 姓名: '张三', 语文: 80 }], scoreSubjects).reason).toBe(
      'missing_no_column',
    )
    expect(parseScoreObjectRows([{ 学号: '01', 体育: 70 }], scoreSubjects).reason).toBe(
      'no_matched_subjects',
    )
  })

  it('readScoreImportFile parses .xlsx through readExcelRows path and keeps scores per class subject config', async () => {
    const file = makeXlsxFile([
      ['学号', '语文', '数学', '总分'],
      ['001', 90, 115, 205],
      ['002', 78, '', 78],
    ])
    const result = await readScoreImportFile(file, scoreSubjects)
    expect(result.ok).toBe(true)
    expect(result.scoreList).toEqual([
      { student_no: '001', subject_id: 11, subject_name: '语文', score: 90 },
      { student_no: '001', subject_id: 12, subject_name: '数学', score: 115 },
      { student_no: '002', subject_id: 11, subject_name: '语文', score: 78 },
    ])
  })

  it('readScoreImportFile parses UTF-8 .csv locally preserving leading zeros in student_no', async () => {
    const csv = '\uFEFF学号,语文,数学\r\n001,85,95\r\n002,0,120.5\r\n'
    const file = new File([csv], 'scores.csv', { type: 'text/csv' })
    const result = await readScoreImportFile(file, scoreSubjects)
    expect(result.ok).toBe(true)
    expect(result.scoreList).toEqual([
      { student_no: '001', subject_id: 11, subject_name: '语文', score: 85 },
      { student_no: '001', subject_id: 12, subject_name: '数学', score: 95 },
      { student_no: '002', subject_id: 11, subject_name: '语文', score: 0 },
      { student_no: '002', subject_id: 12, subject_name: '数学', score: 120.5 },
    ])
  })

  it('readScoreImportFile decodes GBK .csv via TextDecoder sniffing and preserves 001', async () => {
    const file = new File([GBK_CSV_BYTES], 'gbk-scores.csv', { type: 'text/csv' })
    const result = await readScoreImportFile(file, scoreSubjects)
    expect(result.ok).toBe(true)
    expect(result.matchedSubjectNames).toEqual(['语文', '数学'])
    expect(result.scoreList).toEqual([
      { student_no: '001', subject_id: 11, subject_name: '语文', score: 88 },
      { student_no: '001', subject_id: 12, subject_name: '数学', score: 99 },
    ])
  })

  it('strict UTF-8 fatal decode falls back to GBK for confusable GBK short byte sequences without \\ufffd', async () => {
    // 学 in GBK is D1 A7: non-fatal UTF-8 decodes that fragment to Cyrillic 'ѧ' with NO \ufffd.
    const confusableFragment = Uint8Array.from([0xd1, 0xa7])
    expect(new TextDecoder('utf-8').decode(confusableFragment)).not.toContain('\ufffd')
    expect(new TextDecoder('utf-8', { fatal: true }).decode(confusableFragment)).toBe('ѧ')

    // Full GBK CSV: 学号,语文\r\n001,88\r\n002,77\r\n
    // GBK bytes: 学=D1A7 号=BAC5 语=D3EF 文=CEC4 (BAC5 is an invalid UTF-8 continuation -> fatal throws)
    const gbkBytes = Uint8Array.from([
      209, 167, 186, 197, 44, 211, 239, 206, 196, 13, 10, 48, 48, 49, 44, 56, 56, 13, 10, 48, 48, 50,
      44, 55, 55, 13, 10,
    ])
    const strictDecoder = new TextDecoder('utf-8', { fatal: true })
    expect(() => strictDecoder.decode(gbkBytes)).toThrow()

    const file = new File([gbkBytes], 'confusable-gbk.csv', { type: 'text/csv' })
    const result = await readScoreImportFile(file, scoreSubjects)
    expect(result.ok).toBe(true)
    expect(result.matchedSubjectNames).toEqual(['语文'])
    expect(result.scoreList).toEqual([
      { student_no: '001', subject_id: 11, subject_name: '语文', score: 88 },
      { student_no: '002', subject_id: 11, subject_name: '语文', score: 77 },
    ])
  })

  it('UTF-8 CSV containing literal U+FFFD plus Chinese is valid strict UTF-8 and must NOT fall back to GBK', async () => {
    const csvText = '学号,语文,姓名\r\n001,88,张\uFFFD三\r\n002,77,李\uFFFD四\r\n'
    const utf8Bytes = new TextEncoder().encode(csvText)
    // Literal U+FFFD (EF BF BD) is valid UTF-8: fatal decode succeeds, non-fatal contains \ufffd.
    expect(new TextDecoder('utf-8', { fatal: true }).decode(utf8Bytes)).toBe(csvText)
    expect(new TextDecoder('utf-8').decode(utf8Bytes)).toContain('\ufffd')

    const file = new File([utf8Bytes], 'utf8-with-fffd.csv', { type: 'text/csv' })
    const result = await readScoreImportFile(file, scoreSubjects)
    expect(result.ok).toBe(true)
    expect(result.matchedSubjectNames).toEqual(['语文'])
    expect(result.scoreList).toEqual([
      { student_no: '001', subject_id: 11, subject_name: '语文', score: 88 },
      { student_no: '002', subject_id: 11, subject_name: '语文', score: 77 },
    ])
  })

  it('normal UTF-8 Chinese CSV (with or without BOM) is decoded as UTF-8 without wrong GBK fallback', async () => {
    const plainUtf8 = '学号,语文,数学\r\n001,88,95\r\n'
    const utf8Bytes = new TextEncoder().encode(plainUtf8)
    // Strict UTF-8 succeeds on normal Chinese UTF-8 (must not fall back to GBK mojibake).
    expect(new TextDecoder('utf-8', { fatal: true }).decode(utf8Bytes)).toBe(plainUtf8)

    const file = new File([utf8Bytes], 'utf8-no-bom.csv', { type: 'text/csv' })
    const result = await readScoreImportFile(file, scoreSubjects)
    expect(result.ok).toBe(true)
    expect(result.matchedSubjectNames).toEqual(['语文', '数学'])
    expect(result.scoreList).toEqual([
      { student_no: '001', subject_id: 11, subject_name: '语文', score: 88 },
      { student_no: '001', subject_id: 12, subject_name: '数学', score: 95 },
    ])
  })
})
