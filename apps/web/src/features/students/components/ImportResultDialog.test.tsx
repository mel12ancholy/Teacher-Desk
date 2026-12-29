import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import ImportResultDialog from './ImportResultDialog'
import type { ImportResult } from '../types'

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

const failedResult: ImportResult = {
  total: 10,
  success: 7,
  failed: 2,
  duplicate: 1,
  names: ['a', 'b', 'c'],
  errors: ['第1行: x'],
  failed_data: [
    { row: 2, name: '张三', student_no: '001', error: '学号已存在' },
    { row: 4, name: '李四', student_no: '', error: '学号不能为空，请补全后重新导入' },
  ],
}

describe('ImportResultDialog', () => {
  beforeEach(() => {
    downloadExcelMock.mockReset()
    toastMock.success.mockReset()
    toastMock.warning.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders total/success/failed/duplicate statistics, progress and failed rows table', () => {
    renderWithProviders(
      <ImportResultDialog open onOpenChange={vi.fn()} result={failedResult} />,
    )
    expect(screen.getByText('总数据')).toBeInTheDocument()
    expect(screen.getByText('成功')).toBeInTheDocument()
    expect(screen.getByText('失败')).toBeInTheDocument()
    expect(screen.getByText('重复')).toBeInTheDocument()
    expect(screen.getByText('10')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '70')
    expect(screen.getByText('成功率 70%')).toBeInTheDocument()
    expect(screen.getByText(/有 2 条数据导入失败/)).toBeInTheDocument()

    const dialog = screen.getByRole('dialog')
    const table = within(dialog).getByRole('table')
    expect(within(table).getByText('行号')).toBeInTheDocument()
    expect(within(table).getByText('姓名')).toBeInTheDocument()
    expect(within(table).getByText('学号')).toBeInTheDocument()
    expect(within(table).getByText('失败原因')).toBeInTheDocument()

    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(
      within(rows[1]).getAllByRole('cell').map((cell) => cell.textContent),
    ).toEqual(['2', '张三', '001', '学号已存在'])
    expect(
      within(rows[2]).getAllByRole('cell').map((cell) => cell.textContent),
    ).toEqual(['4', '李四', '', '学号不能为空，请补全后重新导入'])

    // Failure details must only appear inside the table, not duplicated in a <ul> list.
    expect(within(dialog).queryByRole('list')).not.toBeInTheDocument()
    expect(screen.queryByText('第 2 行：学号已存在')).not.toBeInTheDocument()
    expect(screen.queryByText('第 4 行：学号不能为空，请补全后重新导入')).not.toBeInTheDocument()
    expect(screen.getAllByText('学号已存在')).toHaveLength(1)
    expect(screen.getAllByText('学号不能为空，请补全后重新导入')).toHaveLength(1)
  })

  it('exports failed data with exact 2D rows, filename and sheet name', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <ImportResultDialog open onOpenChange={vi.fn()} result={failedResult} />,
    )
    await user.click(screen.getByRole('button', { name: '导出失败数据' }))
    expect(downloadExcelMock).toHaveBeenCalledWith(
      [
        ['行号', '姓名', '学号', '失败原因'],
        [2, '张三', '001', '学号已存在'],
        [4, '李四', '', '学号不能为空，请补全后重新导入'],
      ],
      '导入失败数据.xlsx',
      '导入失败数据',
    )
    expect(toastMock.success).toHaveBeenCalledWith('失败数据已导出')
  })

  it('shows all-succeeded message and hides failure export when failed is 0', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderWithProviders(
      <ImportResultDialog
        open
        onOpenChange={onOpenChange}
        result={{ total: 5, success: 5, failed: 0, duplicate: 0, failed_data: [] }}
      />,
    )
    expect(screen.getByText('全部导入成功！')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
    expect(screen.queryByRole('button', { name: '导出失败数据' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '确定' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('does not close on outside interaction (legacy close-on-click-modal=false)', async () => {
    const onOpenChange = vi.fn()
    renderWithProviders(
      <ImportResultDialog open onOpenChange={onOpenChange} result={failedResult} />,
    )
    const overlay = document.querySelector('[data-slot="dialog-overlay"]')
    expect(overlay).not.toBeNull()
    if (overlay) {
      fireEvent.pointerDown(overlay, { button: 0, ctrlKey: false })
      fireEvent.mouseDown(overlay, { button: 0 })
      fireEvent.click(overlay)
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('renders nothing crash-prone when result is null', () => {
    renderWithProviders(<ImportResultDialog open onOpenChange={vi.fn()} result={null} />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
