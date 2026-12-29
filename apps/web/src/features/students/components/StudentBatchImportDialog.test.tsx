import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as XLSX from 'xlsx'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import { STUDENT_IMPORT_TEMPLATE_ROWS } from '../excelSchema'
import StudentBatchImportDialog from './StudentBatchImportDialog'

const { downloadExcelMock, toastMock } = vi.hoisted(() => ({
  downloadExcelMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/shared')>()
  return {
    ...actual,
    downloadExcel: downloadExcelMock,
  }
})

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return {
    ...actual,
    toast: toastMock,
  }
})

const classes = [
  { id: 1, name: '高一(1)班', grade: 1 },
  { id: 2, name: '高一(2)班', grade: 1 },
]

function makeXlsxFile(aoa: unknown[][], name = 'students.xlsx'): File {
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  return new File([out], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

function getFileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]')
  if (!input) throw new Error('file input not found')
  return input as HTMLInputElement
}

// GBK bytes for:
// 姓名,学号,性别,电话,家长电话,地址\r\n
// 张三,001,男,13800000001,13900000001,北京\r\n
// 李四,1,女,13800000002,13900000002,上海\r\n
// 王五,01,男,,,\r\n
// Pre-generated via iconv-lite and verified with TextDecoder('gbk') round-trip,
// because TextEncoder only supports UTF-8.
const GBK_CSV_BYTES = [
  208, 213, 195, 251, 44, 209, 167, 186, 197, 44, 208, 212, 177, 240, 44, 181, 231, 187, 176, 44, 188,
  210, 179, 164, 181, 231, 187, 176, 44, 181, 216, 214, 183, 13, 10, 213, 197, 200, 253, 44, 48, 48, 49,
  44, 196, 208, 44, 49, 51, 56, 48, 48, 48, 48, 48, 48, 48, 49, 44, 49, 51, 57, 48, 48, 48, 48, 48, 48,
  48, 49, 44, 177, 177, 190, 169, 13, 10, 192, 238, 203, 196, 44, 49, 44, 197, 174, 44, 49, 51, 56, 48,
  48, 48, 48, 48, 48, 48, 50, 44, 49, 51, 57, 48, 48, 48, 48, 48, 48, 48, 50, 44, 201, 207, 186, 163, 13,
  10, 205, 245, 206, 229, 44, 48, 49, 44, 196, 208, 44, 44, 44, 13, 10,
]

describe('StudentBatchImportDialog', () => {
  let postSpy: MockInstance<typeof apiClient.post>

  beforeEach(() => {
    downloadExcelMock.mockReset()
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      success: 2,
      failed: 0,
      total: 2,
      duplicate: 0,
      names: ['张三', '李四'],
      errors: [],
      failed_data: [],
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('downloads exact legacy template columns and sample rows via downloadExcel', () => {
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '下载模板' }))
    expect(downloadExcelMock).toHaveBeenCalledWith(
      STUDENT_IMPORT_TEMPLATE_ROWS,
      '学生导入模板.xlsx',
      '学生信息',
    )
    expect(STUDENT_IMPORT_TEMPLATE_ROWS).toHaveLength(4)
  })

  it('parses real xlsx file via readExcelRows, shows preview and posts batch payload', async () => {
    const user = userEvent.setup()
    const onImported = vi.fn()
    const onOpenChange = vi.fn()
    renderWithProviders(
      <StudentBatchImportDialog
        open
        onOpenChange={onOpenChange}
        classes={classes}
        onImported={onImported}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')

    const file = makeXlsxFile([
      ['姓名', '学号', '性别', '电话', '家长电话', '地址'],
      ['张三', '001', '男', '13800138000', '13900139000', '北京市'],
      ['李四', '002', '女', '13800138001', '13900139001', '上海市'],
    ])
    fireEvent.change(getFileInput(), { target: { files: [file] } })

    expect(await screen.findByText('数据预览（共 2 条）')).toBeInTheDocument()
    expect(toastMock.success).toHaveBeenCalledWith('Excel文件解析成功，共2条数据')
    const previewNameCells = screen.getAllByText('张三')
    expect(previewNameCells.length).toBeGreaterThan(0)

    const importButton = within(dialog).getByRole('button', { name: '导入 (2条)' })
    expect(importButton).toBeEnabled()
    await user.click(importButton)

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/students/batch', {
        students: [
          {
            row: 2,
            name: '张三',
            student_no: '001',
            gender: 'male',
            phone: '13800138000',
            parent_phone: '13900139000',
            address: '北京市',
            class_id: 1,
          },
          {
            row: 3,
            name: '李四',
            student_no: '002',
            gender: 'female',
            phone: '13800138001',
            parent_phone: '13900139001',
            address: '上海市',
            class_id: 1,
          },
        ],
      })
    })
    expect(toastMock.success).toHaveBeenCalledWith('成功导入 2 名学生')
    expect(onImported).toHaveBeenCalledWith(
      expect.objectContaining({ success: 2, failed: 0, total: 2 }),
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows inline error and clears preview when required Excel headers are missing', async () => {
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    const file = makeXlsxFile([
      ['姓名', '性别'],
      ['张三', '男'],
    ])
    fireEvent.change(getFileInput(), { target: { files: [file] } })

    expect(
      await screen.findByText('Excel 表头缺少必需列：学号。请使用「下载模板」生成的文件格式'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/数据预览/)).not.toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('warns when Excel has no data rows and keeps import disabled', async () => {
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    const file = makeXlsxFile([['姓名', '学号', '性别', '电话', '家长电话', '地址']])
    fireEvent.change(getFileInput(), { target: { files: [file] } })

    expect(await screen.findByText('Excel文件中没有数据')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^导入/ })).toBeDisabled()
  })

  it('warns with exact Excel row numbers when student_no cells are empty', async () => {
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    const file = makeXlsxFile([
      ['姓名', '学号', '性别'],
      ['张三', '001', '男'],
      ['李四', '', '女'],
    ])
    fireEvent.change(getFileInput(), { target: { files: [file] } })

    expect(
      await screen.findByText('第 3 行学号为空，这些行将无法导入，请补全学号'),
    ).toBeInTheDocument()
  })

  it('disables import button until both class and parsed rows exist, and resets on 重置', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /^导入/ })).toBeDisabled()

    const file = makeXlsxFile([
      ['姓名', '学号', '性别'],
      ['张三', '001', '男'],
    ])
    fireEvent.change(getFileInput(), { target: { files: [file] } })
    await screen.findByText('数据预览（共 1 条）')
    expect(within(dialog).getByRole('button', { name: /^导入/ })).toBeDisabled()

    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '2')
    expect(within(dialog).getByRole('button', { name: /^导入/ })).toBeEnabled()

    await user.click(within(dialog).getByRole('button', { name: '重置' }))
    expect(screen.queryByText(/数据预览/)).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText('选择班级')).toHaveValue('')
    expect(within(dialog).getByRole('button', { name: /^导入/ })).toBeDisabled()
  })

  it('shows inline import error and keeps dialog open when batch endpoint rejects', async () => {
    const user = userEvent.setup()
    postSpy.mockRejectedValueOnce({
      response: { status: 500, data: { detail: '数据库提交失败' } },
    })
    const onImported = vi.fn()
    const onOpenChange = vi.fn()
    renderWithProviders(
      <StudentBatchImportDialog
        open
        onOpenChange={onOpenChange}
        classes={classes}
        onImported={onImported}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')
    const file = makeXlsxFile([
      ['姓名', '学号', '性别'],
      ['张三', '001', '男'],
    ])
    fireEvent.change(getFileInput(), { target: { files: [file] } })
    await screen.findByText('数据预览（共 1 条）')

    await user.click(within(dialog).getByRole('button', { name: '导入 (1条)' }))
    expect(await within(dialog).findByText('数据库提交失败')).toBeInTheDocument()
    expect(onImported).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('resets class selection and preview when reopened after closing', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const { rerender } = renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={onOpenChange} classes={classes} onImported={vi.fn()} />,
    )
    await user.selectOptions(screen.getByLabelText('选择班级'), '2')
    rerender(
      <StudentBatchImportDialog open={false} onOpenChange={onOpenChange} classes={classes} onImported={vi.fn()} />,
    )
    rerender(
      <StudentBatchImportDialog open onOpenChange={onOpenChange} classes={classes} onImported={vi.fn()} />,
    )
    expect(screen.getByLabelText('选择班级')).toHaveValue('')
  })

  it('parses UTF-8 .csv with leading-zero student numbers kept distinct and physical row numbers', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')

    const csvText = [
      '姓名,学号,性别,电话,家长电话,地址',
      '张三,001,男,01380000001,13900000001,北京',
      '',
      '李四,1,女,13800000002,13900000002,上海',
      '王五,01,男,01,,',
      '',
    ].join('\r\n')
    const bytes = new TextEncoder().encode(`\uFEFF${csvText}`)
    const file = new File([bytes], 'students.csv', { type: 'text/csv' })
    fireEvent.change(getFileInput(), { target: { files: [file] } })

    expect(await screen.findByText('数据预览（共 3 条）')).toBeInTheDocument()
    expect(
      within(screen.getByRole('row', { name: /张三/ })).getAllByRole('cell')[1],
    ).toHaveTextContent('001')
    expect(
      within(screen.getByRole('row', { name: /李四/ })).getAllByRole('cell')[1],
    ).toHaveTextContent('1')
    expect(
      within(screen.getByRole('row', { name: /王五/ })).getAllByRole('cell')[1],
    ).toHaveTextContent('01')
    expect(
      within(screen.getByRole('row', { name: /张三/ })).getAllByRole('cell')[3],
    ).toHaveTextContent('01380000001')

    await user.click(within(dialog).getByRole('button', { name: '导入 (3条)' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/students/batch', {
        students: [
          {
            row: 2,
            name: '张三',
            student_no: '001',
            gender: 'male',
            phone: '01380000001',
            parent_phone: '13900000001',
            address: '北京',
            class_id: 1,
          },
          {
            row: 4,
            name: '李四',
            student_no: '1',
            gender: 'female',
            phone: '13800000002',
            parent_phone: '13900000002',
            address: '上海',
            class_id: 1,
          },
          {
            row: 5,
            name: '王五',
            student_no: '01',
            gender: 'male',
            phone: '01',
            parent_phone: '',
            address: '',
            class_id: 1,
          },
        ],
      })
    })
  })

  it('decodes GBK-byte .csv Chinese headers and rows without mojibake or missing-header error', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '2')

    const file = new File([new Uint8Array(GBK_CSV_BYTES)], 'students-gbk.csv', {
      type: 'text/csv',
    })
    fireEvent.change(getFileInput(), { target: { files: [file] } })

    expect(await screen.findByText('数据预览（共 3 条）')).toBeInTheDocument()
    expect(screen.queryByText(/表头缺少必需列/)).not.toBeInTheDocument()
    expect(screen.getByText('张三')).toBeInTheDocument()
    expect(screen.getByText('李四')).toBeInTheDocument()
    expect(screen.getByText('王五')).toBeInTheDocument()
    expect(
      within(screen.getByRole('row', { name: /王五/ })).getAllByRole('cell')[1],
    ).toHaveTextContent('01')

    await user.click(within(dialog).getByRole('button', { name: '导入 (3条)' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/students/batch', {
        students: [
          {
            row: 2,
            name: '张三',
            student_no: '001',
            gender: 'male',
            phone: '13800000001',
            parent_phone: '13900000001',
            address: '北京',
            class_id: 2,
          },
          {
            row: 3,
            name: '李四',
            student_no: '1',
            gender: 'female',
            phone: '13800000002',
            parent_phone: '13900000002',
            address: '上海',
            class_id: 2,
          },
          {
            row: 4,
            name: '王五',
            student_no: '01',
            gender: 'male',
            phone: '',
            parent_phone: '',
            address: '',
            class_id: 2,
          },
        ],
      })
    })
  })

  it('associates the 上传文件 label with the file input element', () => {
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
    )
    const labelledInput = screen.getByLabelText('上传文件')
    expect(labelledInput.tagName).toBe('INPUT')
    expect(labelledInput).toHaveAttribute('type', 'file')
    expect(labelledInput).toBe(getFileInput())
  })

  it('uses locale list separator instead of Chinese 、 in en-US messages', async () => {
    renderWithProviders(
      <StudentBatchImportDialog open onOpenChange={vi.fn()} classes={classes} onImported={vi.fn()} />,
      { locale: 'en-US' },
    )
    const missingHeaderFile = new File(
      [new TextEncoder().encode('foo,bar\n1,2\n')],
      'bad-headers.csv',
      { type: 'text/csv' },
    )
    fireEvent.change(getFileInput(), { target: { files: [missingHeaderFile] } })

    expect(
      await screen.findByText(
        'Excel headers are missing required columns: 姓名, 学号. Please use a file generated by Download Template',
      ),
    ).toBeInTheDocument()

    const emptyNoFile = new File(
      [new TextEncoder().encode('姓名,学号,性别\n张三,001,男\n李四,,女\n王五,,男\n')],
      'empty-no.csv',
      { type: 'text/csv' },
    )
    fireEvent.change(getFileInput(), { target: { files: [emptyNoFile] } })

    const expectedWarning =
      'Student number is empty on row(s) 3, 4; these rows cannot be imported. Please fill in student numbers'
    expect(await screen.findByText(expectedWarning)).toBeInTheDocument()
    expect(toastMock.warning).toHaveBeenCalledWith(expectedWarning)
    for (const call of toastMock.warning.mock.calls) {
      expect(String(call[0])).not.toContain('、')
    }
  })
})
