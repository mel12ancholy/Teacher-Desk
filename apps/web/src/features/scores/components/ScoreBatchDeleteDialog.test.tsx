import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import ScoreBatchDeleteDialog from './ScoreBatchDeleteDialog'

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock }
})

const classes = [
  { id: 1, name: '高一(1)班', grade: 1 },
  { id: 2, name: '高一(2)班', grade: 1 },
]
const semesters = [{ id: 1, name: '2026-1', year: 2026 }]
const subjects = [
  { id: 11, name: '语文', full_score: 100 },
  { id: 12, name: '数学', full_score: 100 },
]

describe('ScoreBatchDeleteDialog', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let deleteSpy: MockInstance<typeof apiClient.delete>
  let previewCountValue: number

  beforeEach(() => {
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    previewCountValue = 5
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(() =>
      Promise.resolve({ count: previewCountValue }),
    )
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({
      message: '已删除 5 条成绩',
      deleted: 5,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function renderDialog(overrides: Partial<ComponentProps<typeof ScoreBatchDeleteDialog>> = {}) {
    const props: ComponentProps<typeof ScoreBatchDeleteDialog> = {
      open: true,
      onOpenChange: vi.fn(),
      classes,
      semesters,
      subjects,
      onDeleted: vi.fn(),
      ...overrides,
    }
    const utils = renderWithProviders(<ScoreBatchDeleteDialog {...props} />)
    return { ...utils, props }
  }

  it('disables confirm and never calls batch-count when class not selected', async () => {
    renderDialog()
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: '批量删除历史成绩' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /确认删除/ })).toBeDisabled()
    // Allow potential timers to pass: no batch-count request should be fired.
    await new Promise((r) => setTimeout(r, 350))
    expect(getSpy).not.toHaveBeenCalledWith('/scores/batch-count', expect.anything())
  })

  it('previews count with exact batch-count params after class selection and gates on DELETE + count > 0', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')

    await user.selectOptions(within(dialog).getByLabelText('班级'), '1')
    await waitFor(
      () =>
        expect(getSpy).toHaveBeenCalledWith('/scores/batch-count', {
          params: {
            class_id: 1,
            semester: undefined,
            subject_id: undefined,
            exam_type: undefined,
            exam_date: undefined,
          },
        }),
      { timeout: 2000 },
    )
    await screen.findByText('当前条件将删除 5 条成绩记录')

    const confirmBtn = within(dialog).getByRole('button', { name: '确认删除 5 条' })
    expect(confirmBtn).toBeDisabled() // confirm text not typed yet

    const confirmInput = within(dialog).getByLabelText('确认输入')
    await user.type(confirmInput, 'delete')
    expect(confirmBtn).toBeDisabled() // case sensitive
    await user.clear(confirmInput)
    await user.type(confirmInput, 'DELETE')
    expect(confirmBtn).not.toBeDisabled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('passes optional semester/subject/exam_type/exam_date params and disables confirm when count becomes 0', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')

    await user.selectOptions(within(dialog).getByLabelText('班级'), '2')
    await user.selectOptions(within(dialog).getByLabelText('学期'), '2026-1')
    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '月考' } })
    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-10-12' } })
    await user.selectOptions(within(dialog).getByLabelText('科目'), '12')

    await waitFor(
      () =>
        expect(getSpy).toHaveBeenLastCalledWith('/scores/batch-count', {
          params: {
            class_id: 2,
            semester: '2026-1',
            subject_id: 12,
            exam_type: '月考',
            exam_date: '2026-10-12',
          },
        }),
      { timeout: 2000 },
    )

    // Now simulate count 0 for next condition change.
    previewCountValue = 0
    await user.selectOptions(within(dialog).getByLabelText('科目'), '11')
    await screen.findByText('当前条件将删除 0 条成绩记录', {}, { timeout: 2000 })
    expect(within(dialog).queryByLabelText('确认输入')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /确认删除/ })).toBeDisabled()
    expect(deleteSpy).not.toHaveBeenCalled()
  })

  it('executes batch delete with matching params, toasts backend message and notifies parent', async () => {
    const user = userEvent.setup()
    const onDeleted = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog({ onDeleted, onOpenChange })
    const dialog = screen.getByRole('dialog')

    await user.selectOptions(within(dialog).getByLabelText('班级'), '1')
    await screen.findByText('当前条件将删除 5 条成绩记录', {}, { timeout: 2000 })
    await user.type(within(dialog).getByLabelText('确认输入'), 'DELETE')

    await user.click(within(dialog).getByRole('button', { name: '确认删除 5 条' }))
    await waitFor(() =>
      expect(deleteSpy).toHaveBeenCalledWith('/scores/batch-delete', {
        params: {
          class_id: 1,
          semester: undefined,
          subject_id: undefined,
          exam_type: undefined,
          exam_date: undefined,
        },
      }),
    )
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('已删除 5 条成绩'))
    expect(onDeleted).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows batch-count and batch-delete error details inline without extra toast.error', async () => {
    getSpy.mockRejectedValueOnce({ response: { status: 403, data: { detail: '无权操作该班级' } } })
    const user = userEvent.setup()
    const { unmount } = renderDialog()
    await user.selectOptions(within(screen.getByRole('dialog')).getByLabelText('班级'), '1')
    await screen.findByText('无权操作该班级', {}, { timeout: 2000 })
    expect(toastMock.error).not.toHaveBeenCalled()
    unmount()

    // Re-mount for delete failure with non-403 detail.
    deleteSpy.mockRejectedValueOnce({
      response: { status: 400, data: { detail: '批量删除参数错误详情' } },
    })
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('班级'), '1')
    await screen.findByText('当前条件将删除 5 条成绩记录', {}, { timeout: 2000 })
    await user.type(within(dialog).getByLabelText('确认输入'), 'DELETE')
    await user.click(within(dialog).getByRole('button', { name: '确认删除 5 条' }))
    await screen.findByText('批量删除参数错误详情')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('resets form, confirm input and preview when closed and reopened', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const { rerender } = renderDialog({ onOpenChange })
    await user.selectOptions(within(screen.getByRole('dialog')).getByLabelText('班级'), '1')
    await screen.findByText('当前条件将删除 5 条成绩记录', {}, { timeout: 2000 })

    const closedProps = {
      open: false,
      onOpenChange,
      classes,
      semesters,
      subjects,
      onDeleted: vi.fn(),
    }
    rerender(<ScoreBatchDeleteDialog {...closedProps} />)
    rerender(<ScoreBatchDeleteDialog {...closedProps} open />)

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText('班级')).toHaveValue('')
    expect(within(dialog).queryByLabelText('确认输入')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /确认删除/ })).toBeDisabled()
  })

  it('I-4: exam type uses Input + datalist with 5 common options and accepts custom exam_type for batch-count', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('班级'), '1')

    const examTypeInput = within(dialog).getByLabelText('考试类型')
    expect(examTypeInput.tagName).toBe('INPUT')
    expect((examTypeInput as HTMLInputElement).id.length).toBeGreaterThan(0)
    const listId = examTypeInput.getAttribute('list')
    expect(listId).toBeTruthy()
    const datalist = document.getElementById(listId as string) as HTMLDataListElement | null
    expect(datalist).not.toBeNull()
    expect(Array.from(datalist!.options).map((o) => o.value)).toEqual([
      '期中考试',
      '期末考试',
      '月考',
      '测验',
      '模拟考试',
    ])

    fireEvent.change(examTypeInput, { target: { value: '折算考试' } })
    await waitFor(
      () =>
        expect(getSpy).toHaveBeenCalledWith('/scores/batch-count', {
          params: expect.objectContaining({
            class_id: 1,
            exam_type: '折算考试',
          }),
        }),
      { timeout: 2000 },
    )
    expect(toastMock.error).not.toHaveBeenCalled()
  })
})
