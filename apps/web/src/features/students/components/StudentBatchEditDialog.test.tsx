import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import StudentBatchEditDialog from './StudentBatchEditDialog'
import type { Student } from '../types'

const { confirmDialogMock, toastMock } = vi.hoisted(() => ({
  confirmDialogMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return {
    ...actual,
    confirmDialog: confirmDialogMock,
    toast: toastMock,
  }
})

const classes = [
  { id: 1, name: '高一(1)班', grade: 1 },
  { id: 2, name: '高一(2)班', grade: 1 },
]

const selectedStudents: Student[] = [
  { id: 11, name: '张三', student_no: '001', gender: 'male', class_id: 1 },
  { id: 12, name: '李四', student_no: '002', gender: 'female', class_id: 1 },
]

describe('StudentBatchEditDialog', () => {
  let putSpy: MockInstance<typeof apiClient.put>

  beforeEach(() => {
    confirmDialogMock.mockReset()
    confirmDialogMock.mockResolvedValue(true)
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders selected count and disables nothing initially but warns when no field selected', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    renderWithProviders(
      <StudentBatchEditDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={onDone}
      />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('已选择 2 名学生')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '确认修改 (2)' }))

    expect(await within(dialog).findByText('请至少选择一项要修改的内容')).toBeInTheDocument()
    expect(confirmDialogMock).not.toHaveBeenCalled()
    expect(putSpy).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('submits only selected non-empty fields per student after confirmDialog confirmation', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    renderWithProviders(
      <StudentBatchEditDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={onDone}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('修改班级'), '2')
    await user.type(within(dialog).getByLabelText('修改家长电话'), '13999990000')
    await user.click(within(dialog).getByRole('button', { name: '确认修改 (2)' }))

    await waitFor(() => expect(putSpy).toHaveBeenCalledTimes(2))
    expect(confirmDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: '批量修改确认' }),
    )
    expect(putSpy).toHaveBeenNthCalledWith(1, '/students/11', {
      class_id: 2,
      parent_phone: '13999990000',
    })
    expect(putSpy).toHaveBeenNthCalledWith(2, '/students/12', {
      class_id: 2,
      parent_phone: '13999990000',
    })
    expect(onDone).toHaveBeenCalledWith({
      successCount: 2,
      failCount: 0,
      errorMessages: [],
    })
  })

  it('collects per-student failure details and reports successCount/failCount via onDone', async () => {
    const user = userEvent.setup()
    putSpy
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce({ response: { status: 400, data: { detail: '无权修改该学生' } } })
    const onDone = vi.fn()
    renderWithProviders(
      <StudentBatchEditDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={onDone}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('修改电话'), '13800001111')
    await user.click(within(dialog).getByRole('button', { name: '确认修改 (2)' }))

    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith({
        successCount: 1,
        failCount: 1,
        errorMessages: ['李四: 无权修改该学生'],
      })
    })
    expect(putSpy).toHaveBeenNthCalledWith(1, '/students/11', { phone: '13800001111' })
    expect(putSpy).toHaveBeenNthCalledWith(2, '/students/12', { phone: '13800001111' })
  })

  it('does not call update API when confirmation is rejected', async () => {
    const user = userEvent.setup()
    confirmDialogMock.mockResolvedValueOnce(false)
    const onDone = vi.fn()
    renderWithProviders(
      <StudentBatchEditDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={onDone}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('修改地址'), '北京市')
    await user.click(within(dialog).getByRole('button', { name: '确认修改 (2)' }))

    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(putSpy).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('shows warning when selectedStudents is empty', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <StudentBatchEditDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        selectedStudents={[]}
        onDone={vi.fn()}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('修改电话'), '138')
    await user.click(within(dialog).getByRole('button', { name: '确认修改 (0)' }))
    expect(await within(dialog).findByText('请先选择要修改的学生')).toBeInTheDocument()
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('resets batch edit form fields on close and reopen', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const { rerender } = renderWithProviders(
      <StudentBatchEditDialog
        open
        onOpenChange={onOpenChange}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={vi.fn()}
      />,
    )
    await user.type(screen.getByLabelText('修改电话'), '138')
    rerender(
      <StudentBatchEditDialog
        open={false}
        onOpenChange={onOpenChange}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={vi.fn()}
      />,
    )
    rerender(
      <StudentBatchEditDialog
        open
        onOpenChange={onOpenChange}
        classes={classes}
        selectedStudents={selectedStudents}
        onDone={vi.fn()}
      />,
    )
    expect(screen.getByLabelText('修改电话')).toHaveValue('')
    expect(screen.getByLabelText('修改班级')).toHaveValue('')
  })
})
