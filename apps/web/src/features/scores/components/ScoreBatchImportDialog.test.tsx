import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as XLSX from 'xlsx'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import ScoreBatchImportDialog from './ScoreBatchImportDialog'

const { toastMock, downloadExcelMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  downloadExcelMock: vi.fn(),
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock }
})

vi.mock('@teacher-desk/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/shared')>()
  return { ...actual, downloadExcel: downloadExcelMock }
})

const classes = [
  { id: 1, name: '高一(1)班', grade: 1 },
  { id: 2, name: '高一(2)班', grade: 1 },
]
const subjects = [
  { id: 11, name: '语文', full_score: 100 },
  { id: 12, name: '数学', full_score: 120 },
  { id: 13, name: '体育', full_score: 100 },
]
const semesters = [{ id: 1, name: '2026-1', year: 2026 }]

const classSubjects = [
  { id: 1, class_id: 1, subject_id: 11, subject_name: '语文', is_teaching: true, is_score_related: true },
  { id: 2, class_id: 1, subject_id: 12, subject_name: '数学', is_teaching: true, is_score_related: true },
  { id: 3, class_id: 1, subject_id: 13, subject_name: '体育', is_teaching: true, is_score_related: false },
  { id: 4, class_id: 2, subject_id: 13, subject_name: '体育', is_teaching: true, is_score_related: false },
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

function renderDialog(overrides: Partial<ComponentProps<typeof ScoreBatchImportDialog>> = {}) {
  const props: ComponentProps<typeof ScoreBatchImportDialog> = {
    open: true,
    onOpenChange: vi.fn(),
    classes,
    subjects,
    semesters,
    onImported: vi.fn(),
    ...overrides,
  }
  const utils = renderWithProviders(<ScoreBatchImportDialog {...props} />)
  return { ...utils, props }
}

async function selectClassAndSemester() {
  const user = userEvent.setup()
  const dialog = screen.getByRole('dialog')
  await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')
  await user.selectOptions(within(dialog).getByLabelText('选择学期'), '2026-1')
  return user
}

describe('ScoreBatchImportDialog', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>

  beforeEach(() => {
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()
    downloadExcelMock.mockReset()
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string) => {
      if (url === '/subjects/class/1') return Promise.resolve(classSubjects.filter((c) => c.class_id === 1))
      if (url === '/subjects/class/2') return Promise.resolve(classSubjects.filter((c) => c.class_id === 2))
      return Promise.resolve([])
    })
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: 2, failed: 0, errors: [] })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('warns and never downloads template when no class is selected', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: '批量导入成绩' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: '下载模板' }))
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalled())
    expect(downloadExcelMock).not.toHaveBeenCalled()
    expect(getSpy).not.toHaveBeenCalled()
  })

  it('downloads exact template columns (score-related only), filename and sheet for class', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')
    await user.click(within(dialog).getByRole('button', { name: '下载模板' }))

    await waitFor(() => expect(downloadExcelMock).toHaveBeenCalledTimes(1))
    expect(downloadExcelMock).toHaveBeenCalledWith(
      [
        ['学号', '语文', '数学'],
        ['1', '', ''],
        ['2', '', ''],
      ],
      '成绩导入模板_高一(1)班.xlsx',
      '成绩信息',
    )
    expect(toastMock.warning).not.toHaveBeenCalled()
  })

  it('warns on template download and upload when class has no score-related subjects', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '2')

    await user.click(within(dialog).getByRole('button', { name: '下载模板' }))
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(1))
    expect(downloadExcelMock).not.toHaveBeenCalled()

    const file = makeXlsxFile([
      ['学号', '体育'],
      ['001', 60],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId('parse-summary')).not.toBeInTheDocument()
  })

  it('blocks file upload before choosing class and unsupported file extensions', async () => {
    renderDialog()
    const dialog = screen.getByRole('dialog')
    const input = within(dialog).getByLabelText('上传文件')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
    ])
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('parse-summary')).not.toBeInTheDocument()

    await userEvent.setup().selectOptions(within(dialog).getByLabelText('选择班级'), '1')
    const txt = new File(['hello'], 'scores.txt', { type: 'text/plain' })
    fireEvent.change(input, { target: { files: [txt] } })
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId('parse-summary')).not.toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('parses .xlsx by score-related column mapping, ignoring grade/total columns and clearing stale parse on class change', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')

    const file = makeXlsxFile([
      ['学号', '姓名', '语文', '语等', '数学', '总分', '综'],
      ['001', '张三', 85.5, 'A', 110, 195.5, '优'],
      ['002', '李四', '', '', 120, 120, '良'],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })

    const summary = await screen.findByTestId('parse-summary')
    expect(summary).toHaveTextContent('2')
    expect(summary).toHaveTextContent('3')
    expect(summary).toHaveTextContent('语文')
    expect(summary).toHaveTextContent('数学')
    expect(summary).not.toHaveTextContent('体育')
    const preview = within(dialog).getByLabelText('数据预览') as HTMLTextAreaElement
    expect(preview.value).toContain('001')
    expect(preview.value).toContain('85.5')

    // Changing class clears previous parsed file data (template columns change per class).
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '2')
    expect(screen.queryByTestId('parse-summary')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('数据预览')).not.toBeInTheDocument()
  })

  it('reports missing 学号 column and unmatched subject columns without importing', async () => {
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await userEvent.setup().selectOptions(within(dialog).getByLabelText('选择班级'), '1')

    const missingNo = makeXlsxFile([
      ['姓名', '语文'],
      ['张三', 80],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [missingNo] } })
    await screen.findByText('模板中缺少「学号」列，请重新下载模板')
    expect(toastMock.warning).toHaveBeenCalled()

    const unmatched = makeXlsxFile([
      ['学号', '体育', '总分'],
      ['001', 60, 60],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [unmatched] } })
    await screen.findByText('未匹配到任何「成绩相关」科目列，请按模板填写后重新上传')
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('parses .csv UTF-8 preserving leading-zero student_no and posts exact batch import payload on success', async () => {
    const onOpenChange = vi.fn()
    const onImported = vi.fn()
    renderDialog({ onOpenChange, onImported })
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const csv = '\uFEFF学号,语文,数学\r\n001,88,0\r\n'
    fireEvent.change(within(dialog).getByLabelText('上传文件'), {
      target: { files: [new File([csv], 'scores.csv', { type: 'text/csv' })] },
    })
    await screen.findByTestId('parse-summary')

    await user.selectOptions(within(dialog).getByLabelText('考试类型'), '月考')
    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-11-11' } })
    await user.click(within(dialog).getByRole('button', { name: '导入' }))

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/scores/batch', {
        scores: [
          {
            student_no: '001',
            class_id: 1,
            subject_id: 11,
            score: 88,
            exam_type: '月考',
            exam_date: '2026-11-11',
            semester: '2026-1',
          },
          {
            student_no: '001',
            class_id: 1,
            subject_id: 12,
            score: 0,
            exam_type: '月考',
            exam_date: '2026-11-11',
            semester: '2026-1',
          },
        ],
      }),
    )
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('成功导入 2 条成绩'))
    expect(onImported).toHaveBeenCalledWith({ success: 2, failed: 0, errors: [] })
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('validates class, semester and parsed scores before POST /scores/batch', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')

    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    expect(postSpy).not.toHaveBeenCalled()

    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')
    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    expect(postSpy).not.toHaveBeenCalled()

    await user.selectOptions(within(dialog).getByLabelText('选择学期'), '2026-1')
    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    expect(toastMock.warning).toHaveBeenCalledTimes(3)
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('partial failure keeps dialog open, toasts warning and lists all backend error details inline', async () => {
    const result = {
      success: 1,
      failed: 2,
      errors: ['第2行: 学号 999 在该班级不存在', '第3行: 成绩超出本场满分'],
    }
    postSpy.mockResolvedValueOnce(result)
    const onOpenChange = vi.fn()
    const onImported = vi.fn()
    renderDialog({ onOpenChange, onImported })
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')
    await user.click(within(dialog).getByRole('button', { name: '导入' }))

    await screen.findByText('第2行: 学号 999 在该班级不存在')
    expect(screen.getByText('第3行: 成绩超出本场满分')).toBeInTheDocument()
    expect(toastMock.warning).toHaveBeenCalledWith('导入失败 2 条')
    expect(onImported).toHaveBeenCalledWith(result)
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows HTTP error detail inline on import failure, keeps dialog open and never calls toast.error', async () => {
    postSpy.mockRejectedValueOnce({
      response: { status: 403, data: { detail: '无权在该班级添加成绩（后端详情）' } },
    })
    const onOpenChange = vi.fn()
    const onImported = vi.fn()
    renderDialog({ onOpenChange, onImported })
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')
    await user.click(within(dialog).getByRole('button', { name: '导入' }))

    await screen.findByText('无权在该班级添加成绩（后端详情）')
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(onImported).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows network/unstructured HTTP failure as localized fallback, not raw transport text', async () => {
    postSpy.mockRejectedValueOnce(new Error('Network Error'))
    const onOpenChange = vi.fn()
    renderDialog({ onOpenChange })
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')
    await user.click(within(dialog).getByRole('button', { name: '导入' }))

    await screen.findByText('批量导入失败，请稍后重试')
    expect(screen.queryByText(/Network Error/)).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('resets class, semester and parsed preview when closed and reopened', async () => {
    const onOpenChange = vi.fn()
    const { rerender } = renderDialog({ onOpenChange })
    await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')
    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')

    const base = {
      open: false,
      onOpenChange,
      classes,
      subjects,
      semesters,
      onImported: vi.fn(),
    }
    rerender(<ScoreBatchImportDialog {...base} />)
    rerender(<ScoreBatchImportDialog {...base} open />)

    const reopened = screen.getByRole('dialog')
    expect(within(reopened).getByLabelText('选择班级')).toHaveValue('')
    expect(within(reopened).getByLabelText('选择学期')).toHaveValue('')
    expect(screen.queryByTestId('parse-summary')).not.toBeInTheDocument()
    expect(within(reopened).queryByLabelText('数据预览')).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('I-5: partial row failures trim scoreList to failed rows only, and retry POST body excludes succeeded rows', async () => {
    postSpy
      .mockResolvedValueOnce({
        success: 2,
        failed: 1,
        errors: ['第2行: 学号 002 成绩超出本场满分'],
      })
      .mockResolvedValueOnce({ success: 1, failed: 0, errors: [] })
    const onOpenChange = vi.fn()
    renderDialog({ onOpenChange })
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
      ['002', 85],
      ['003', 90],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')
    toastMock.success.mockClear()

    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    await screen.findByText('第2行: 学号 002 成绩超出本场满分')
    await screen.findByText(/已成功导入 2 条，剩余 1 条失败/)

    // Never toast whole-batch success on partial failure, keep dialog open.
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()

    // Retry: only original row 2 is submitted (succeeded rows 1 and 3 are not re-sent).
    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(2))
    expect(postSpy.mock.calls[1]).toEqual([
      '/scores/batch',
      {
        scores: [
          {
            student_no: '002',
            class_id: 1,
            subject_id: 11,
            score: 85,
            exam_type: '期中考试',
            exam_date: null,
            semester: '2026-1',
          },
        ],
      },
    ])
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('成功导入 1 条成绩'))
    expect(toastMock.success).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('I-5: retry row numbers are interpreted relative to the current submitted snapshot each round', async () => {
    postSpy
      .mockResolvedValueOnce({
        success: 2,
        failed: 2,
        errors: ['第2行: 错误A', '第4行: 错误B'],
      })
      .mockResolvedValueOnce({
        success: 1,
        failed: 1,
        errors: ['第2行: 错误B仍未通过'],
      })
      .mockResolvedValueOnce({ success: 1, failed: 0, errors: [] })
    renderDialog()
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 70],
      ['002', 72],
      ['003', 74],
      ['004', 76],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')

    const importBtn = within(dialog).getByRole('button', { name: '导入' })
    await user.click(importBtn)
    await screen.findByText('第4行: 错误B')

    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    await screen.findByText('第2行: 错误B仍未通过')
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(2))
    const secondScores = (postSpy.mock.calls[1][1] as { scores: Array<{ student_no: string }> }).scores
    expect(secondScores.map((s) => s.student_no)).toEqual(['002', '004'])

    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(3))
    const thirdScores = (postSpy.mock.calls[2][1] as { scores: Array<{ student_no: string }> }).scores
    expect(thirdScores.map((s) => s.student_no)).toEqual(['004'])
  })

  it('I-5: rollback/non-row errors never toast success, clear resendable list and require reselecting file', async () => {
    postSpy
      .mockResolvedValueOnce({
        success: 2,
        failed: 2,
        errors: ['第1行: 部分校验错误', '数据库错误，本次导入已回滚，未写入任何记录'],
      })
      .mockResolvedValueOnce({
        success: 0,
        failed: 0,
        errors: ['JSON 解析失败: Unexpected token'],
      })
    const onOpenChange = vi.fn()
    renderDialog({ onOpenChange })
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
      ['002', 85],
      ['003', 90],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')
    toastMock.success.mockClear()

    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    await screen.findByText('数据库错误，本次导入已回滚，未写入任何记录')
    expect(screen.getByText('第1行: 部分校验错误')).toBeInTheDocument()
    expect(toastMock.success).not.toHaveBeenCalled()
    // Cleared scoreList & preview/summary so user cannot blindly resend rolled-back rows.
    expect(screen.queryByTestId('parse-summary')).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText('数据预览')).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)

    // Clicking Import again with cleared list does NOT POST again.
    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))

    // Non-row JSON parse error shape also never toasts success and clears parsed list.
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')
    toastMock.success.mockClear()
    await user.click(within(dialog).getByRole('button', { name: '导入' }))
    await screen.findByText('JSON 解析失败: Unexpected token')
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.warning).toHaveBeenCalledWith('导入失败 1 条')
    expect(screen.queryByTestId('parse-summary')).not.toBeInTheDocument()
  })

  it('falls back to errors.length for failed count when failed is 0 and multiple non-row errors are returned', async () => {
    const result = {
      success: 0,
      failed: 0,
      errors: ['数据库错误，本次导入已回滚，未写入任何记录', '批次整体校验未通过'],
    }
    postSpy.mockResolvedValueOnce(result)
    const onOpenChange = vi.fn()
    renderDialog({ onOpenChange })
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
      ['002', 85],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })
    await screen.findByTestId('parse-summary')
    toastMock.success.mockClear()
    await user.click(within(dialog).getByRole('button', { name: '导入' }))

    await screen.findByText('批次整体校验未通过')
    expect(toastMock.warning).toHaveBeenCalledWith('导入失败 2 条')
    expect(screen.getAllByText('导入失败 2 条').length).toBeGreaterThan(0)
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('M-3: class subjects HTTP failure shows localized load-failure prompt instead of noScoreSubjects', async () => {
    getSpy.mockImplementation((url: string) => {
      if (url === '/subjects/class/1') {
        return Promise.reject({ response: { status: 500, data: {} } })
      }
      return Promise.resolve([])
    })
    renderDialog()
    const user = await selectClassAndSemester()
    const dialog = screen.getByRole('dialog')

    const file = makeXlsxFile([
      ['学号', '语文'],
      ['001', 80],
    ])
    fireEvent.change(within(dialog).getByLabelText('上传文件'), { target: { files: [file] } })

    await screen.findByText('加载班级科目失败，请稍后重试')
    expect(screen.queryByText(/该班级没有「成绩相关」的科目/)).not.toBeInTheDocument()
    expect(toastMock.warning).not.toHaveBeenCalledWith(expect.stringContaining('成绩相关'))
    expect(toastMock.error).not.toHaveBeenCalled()
  })
})
