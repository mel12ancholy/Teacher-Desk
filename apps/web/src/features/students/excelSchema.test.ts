import { describe, expect, it } from 'vitest'
import {
  STUDENT_EXPORT_HEADERS,
  STUDENT_EXPORT_SHEET_NAME,
  STUDENT_FAILED_EXPORT_FILENAME,
  STUDENT_FAILED_EXPORT_HEADERS,
  STUDENT_FAILED_EXPORT_SHEET_NAME,
  STUDENT_IMPORT_HEADERS,
  STUDENT_IMPORT_SHEET_NAME,
  STUDENT_IMPORT_TEMPLATE_FILENAME,
  STUDENT_IMPORT_TEMPLATE_ROWS,
  buildBatchImportPayload,
  buildFailedExportRows,
  buildStudentExportRows,
  parseExcelObjectRows,
  studentExportFilename,
} from './excelSchema'

describe('excelSchema protocol constants and template', () => {
  it('keeps exact legacy template headers, rows, filename and sheet name', () => {
    expect(STUDENT_IMPORT_HEADERS).toEqual(['姓名', '学号', '性别', '电话', '家长电话', '地址'])
    expect(STUDENT_IMPORT_TEMPLATE_ROWS).toEqual([
      ['姓名', '学号', '性别', '电话', '家长电话', '地址'],
      ['张三', '001', '男', '13800138000', '13900139000', '北京市'],
      ['李四', '002', '女', '13800138001', '13900139001', '上海市'],
      ['王五', '003', '男', '13800138002', '13900139002', '广州市'],
    ])
    expect(STUDENT_IMPORT_TEMPLATE_FILENAME).toBe('学生导入模板.xlsx')
    expect(STUDENT_IMPORT_SHEET_NAME).toBe('学生信息')
  })

  it('builds roster export 2D rows with exact legacy columns, gender labels and values', () => {
    const rows = buildStudentExportRows([
      {
        id: 1,
        name: '张三',
        student_no: '001',
        gender: 'male',
        class_id: 1,
        class_name: '高一(1)班',
        phone: '138',
        parent_phone: '139',
        address: '北京市',
      },
      {
        id: 2,
        name: '李四',
        student_no: '002',
        gender: 'female',
        class_id: 1,
        class_name: null,
        phone: null,
        parent_phone: undefined,
        address: null,
      },
    ])
    expect(STUDENT_EXPORT_HEADERS).toEqual(['姓名', '学号', '性别', '班级', '电话', '家长电话', '地址'])
    expect(STUDENT_EXPORT_SHEET_NAME).toBe('学生名单')
    expect(rows).toEqual([
      ['姓名', '学号', '性别', '班级', '电话', '家长电话', '地址'],
      ['张三', '001', '男', '高一(1)班', '138', '139', '北京市'],
      ['李四', '002', '女', '', '', '', ''],
    ])
  })

  it('formats export filename with ISO date prefix like legacy', () => {
    expect(studentExportFilename(new Date('2026-12-29T12:30:00Z'))).toBe('学生名单_2026-12-29.xlsx')
  })
})

describe('parseExcelObjectRows', () => {
  it('maps Chinese headers, trims cells, maps 女 -> female and defaults other gender to male', () => {
    const result = parseExcelObjectRows([
      { 姓名: ' 张三 ', 学号: 1, 性别: '女', 电话: 13800138000, 家长电话: '', 地址: ' 北京 ' },
      { 姓名: '李四', 学号: '002', 性别: '男', 电话: '', 家长电话: '139', 地址: '' },
      { 姓名: '王五', 学号: '003', 性别: '', 电话: '', 家长电话: '', 地址: '' },
    ])
    expect(result.missingHeaders).toEqual([])
    expect(result.empty).toBe(false)
    expect(result.rows).toEqual([
      { row: 2, name: '张三', student_no: '1', gender: 'female', phone: '13800138000', parent_phone: '', address: '北京' },
      { row: 3, name: '李四', student_no: '002', gender: 'male', phone: '', parent_phone: '139', address: '' },
      { row: 4, name: '王五', student_no: '003', gender: 'male', phone: '', parent_phone: '', address: '' },
    ])
  })

  it('trims header keys so padded Chinese headers still map', () => {
    const result = parseExcelObjectRows([
      { ' 姓名 ': '张三', ' 学号 ': '001', ' 性别 ': '女' },
    ])
    expect(result.missingHeaders).toEqual([])
    expect(result.rows[0]).toMatchObject({ name: '张三', student_no: '001', gender: 'female' })
  })

  it('filters out completely empty rows while preserving original Excel row numbers', () => {
    const result = parseExcelObjectRows([
      { 姓名: '张三', 学号: '001', 性别: '男', 电话: '', 家长电话: '', 地址: '' },
      { 姓名: '', 学号: '', 性别: '', 电话: '', 家长电话: '', 地址: '' },
      { 姓名: '李四', 学号: '', 性别: '女', 电话: '', 家长电话: '', 地址: '' },
    ])
    expect(result.rows.map((r) => r.row)).toEqual([2, 4])
    expect(result.rows[1].student_no).toBe('')
  })

  it('reports missing required headers (姓名 / 学号) and returns no rows', () => {
    const result = parseExcelObjectRows([
      { 姓名: '张三', 性别: '男' },
      { 学号: '001' },
    ])
    expect(result.missingHeaders).toEqual(['学号'])
    expect(result.rows).toEqual([])
  })

  it('reports both missing required headers when neither exists', () => {
    const result = parseExcelObjectRows([{ name: 'Alice' }])
    expect(result.missingHeaders).toEqual(['姓名', '学号'])
  })

  it('returns empty flag for zero-row input', () => {
    expect(parseExcelObjectRows([])).toEqual({ rows: [], missingHeaders: [], empty: true })
  })
})

describe('import payload and failure export builders', () => {
  it('attaches selected class_id to every imported student like legacy', () => {
    const parsed = parseExcelObjectRows([
      { 姓名: '张三', 学号: '001', 性别: '男' },
      { 姓名: '李四', 学号: '002', 性别: '女' },
    ]).rows
    const payload = buildBatchImportPayload(parsed, 7)
    expect(payload).toEqual({
      students: [
        { row: 2, name: '张三', student_no: '001', gender: 'male', phone: '', parent_phone: '', address: '', class_id: 7 },
        { row: 3, name: '李四', student_no: '002', gender: 'female', phone: '', parent_phone: '', address: '', class_id: 7 },
      ],
    })
  })

  it('builds failure detail export 2D rows with exact legacy headers and data', () => {
    const rows = buildFailedExportRows([
      { row: 2, name: '张三', student_no: '001', error: '学号已存在' },
      { row: 3, name: '李四', student_no: '', error: '学号不能为空，请补全后重新导入' },
    ])
    expect(rows).toEqual([
      ['行号', '姓名', '学号', '失败原因'],
      [2, '张三', '001', '学号已存在'],
      [3, '李四', '', '学号不能为空，请补全后重新导入'],
    ])
    expect(STUDENT_FAILED_EXPORT_HEADERS).toEqual(['行号', '姓名', '学号', '失败原因'])
    expect(STUDENT_FAILED_EXPORT_FILENAME).toBe('导入失败数据.xlsx')
    expect(STUDENT_FAILED_EXPORT_SHEET_NAME).toBe('导入失败数据')
  })
})
