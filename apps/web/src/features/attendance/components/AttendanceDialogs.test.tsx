import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import {
  echartsMockInitCalls,
  echartsMockInstances,
  resetEChartsMock,
} from '../../../../../../tests/frontend/echarts-mock'
import AttendanceFormDialog from './AttendanceFormDialog'
import AttendanceBatchDialog from './AttendanceBatchDialog'
import AttendanceDayDialog from './AttendanceDayDialog'
import AttendanceAnalysisDialog from './AttendanceAnalysisDialog'
import type { AttendanceRecord } from '../types'

const { confirmDialogMock, alertDialogMock, toastMock } = vi.hoisted(() => ({
  confirmDialogMock: vi.fn(),
  alertDialogMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return {
    ...actual,
    confirmDialog: confirmDialogMock,
    alertDialog: alertDialogMock,
    toast: toastMock,
  }
})

const classes = [
  { id: 1, name: '七(1)班', grade: 7 },
  { id: 2, name: '七(2)班', grade: 7 },
]

const students = [
  { id: 11, name: '张三', student_no: '001', class_id: 1, class_name: '七(1)班' },
  { id: 12, name: '李四', student_no: '002', class_id: 1, class_name: '七(1)班' },
  { id: 21, name: '王五', student_no: '003', class_id: 2, class_name: '七(2)班' },
]

function rec(
  id: number,
  studentId: number,
  classId: number,
  name: string,
  date: string,
  status: string,
  remark = '',
  className: string | null = null,
): AttendanceRecord {
  return {
    id,
    student_id: studentId,
    class_id: classId,
    student_name: name,
    date,
    status,
    remark,
    class_name: className,
  }
}

function renderDialog(ui: ReactElement, options?: { locale?: string }) {
  // Reuse shared providers (i18n + FeedbackHost) so toast/Dialog/Radix behavior matches production.
  return renderWithProviders(ui, { locale: options?.locale ?? 'zh-CN' })
}

describe('AttendanceFormDialog', () => {
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    for (const fn of Object.values(toastMock)) fn.mockReset()
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 1 } as never)
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 8 } as never)
  })

  afterEach(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    cleanup()
    vi.restoreAllMocks()
    resetEChartsMock()
  })

  it('validates required class/student/date in create mode before posting', async () => {
    const user = userEvent.setup()
    renderDialog(
      <AttendanceFormDialog open onOpenChange={vi.fn()} isEdit={false} editingRow={null} students={students} classes={classes} />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('录入考勤')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: '确认' }))
    expect(await within(dialog).findByText('请选择班级')).toBeInTheDocument()
    expect(within(dialog).getByText('请选择学生')).toBeInTheDocument()
    expect(within(dialog).getByText('请选择日期')).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('submits exact create payload after class filtering and status selection', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const onSaved = vi.fn()
    renderDialog(
      <AttendanceFormDialog
        open
        onOpenChange={onOpenChange}
        isEdit={false}
        editingRow={null}
        students={students}
        classes={classes}
        defaultClassId={1}
        onSaved={onSaved}
      />,
    )
    const dialog = screen.getByRole('dialog')
    // Only class 1 students appear after class preselected.
    const studentSelect = within(dialog).getByLabelText('学生') as HTMLSelectElement
    const optionLabels = Array.from(studentSelect.options).map((o) => o.textContent)
    expect(optionLabels).toContain('张三')
    expect(optionLabels).not.toContain('王五')

    await user.selectOptions(studentSelect, '11')
    fireEvent.change(within(dialog).getByLabelText('日期'), { target: { value: '2026-12-10' } })
    await user.click(within(dialog).getByRole('radio', { name: '迟到' }))
    fireEvent.change(within(dialog).getByLabelText('备注'), { target: { value: '堵车' } })

    await user.click(within(dialog).getByRole('button', { name: '确认' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance', {
        student_id: 11,
        class_id: 1,
        date: '2026-12-10',
        status: 'late',
        remark: '堵车',
      }),
    )
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('创建成功'))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('prefills edit form, disables immutable fields and sends only { status, remark } on PUT', async () => {
    const user = userEvent.setup()
    const editing = rec(8, 12, 1, '李四', '2026-12-10T00:00:00', 'late', '原备注')
    const onSaved = vi.fn()
    renderDialog(
      <AttendanceFormDialog
        open
        onOpenChange={vi.fn()}
        isEdit
        editingRow={editing}
        students={students}
        classes={classes}
        defaultClassId={1}
        onSaved={onSaved}
      />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('编辑考勤')).toBeInTheDocument()

    const classSelect = within(dialog).getByLabelText('班级') as HTMLSelectElement
    const studentSelect = within(dialog).getByLabelText('学生') as HTMLSelectElement
    const dateInput = within(dialog).getByLabelText('日期') as HTMLInputElement
    expect(classSelect.value).toBe('1')
    expect(studentSelect.value).toBe('12')
    expect(dateInput.value).toBe('2026-12-10')
    expect(classSelect).toBeDisabled()
    expect(studentSelect).toBeDisabled()
    expect(dateInput).toBeDisabled()

    await user.click(within(dialog).getByRole('radio', { name: '请假' }))
    const remarkInput = within(dialog).getByLabelText('备注')
    await user.clear(remarkInput)
    await user.type(remarkInput, '病假半天')

    await user.click(within(dialog).getByRole('button', { name: '确认' }))
    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith('/attendance/8', { status: 'leave', remark: '病假半天' }),
    )
    expect(postSpy).not.toHaveBeenCalled()
    expect(toastMock.success).toHaveBeenCalledWith('修改成功')
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('shows backend 400 detail inline and keeps dialog open without error toast or onSaved', async () => {
    const user = userEvent.setup()
    postSpy.mockRejectedValueOnce({ response: { status: 400, data: { detail: '该日期已有考勤记录' } } })
    const onOpenChange = vi.fn()
    const onSaved = vi.fn()
    renderDialog(
      <AttendanceFormDialog
        open
        onOpenChange={onOpenChange}
        isEdit={false}
        editingRow={null}
        students={students}
        classes={classes}
        defaultClassId={1}
        defaultDate="2026-12-10"
        onSaved={onSaved}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('学生'), '11')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    expect(await within(dialog).findByText('该日期已有考勤记录')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(onSaved).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('shows localized fallback on Network Error and never renders raw Network Error', async () => {
    const user = userEvent.setup()
    postSpy.mockRejectedValueOnce(new Error('Network Error'))
    renderDialog(
      <AttendanceFormDialog
        open
        onOpenChange={vi.fn()}
        isEdit={false}
        editingRow={null}
        students={students}
        classes={classes}
        defaultClassId={1}
        defaultDate="2026-12-10"
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('学生'), '11')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('保存失败'))
    expect(screen.queryByText('Network Error')).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })
})

describe('AttendanceBatchDialog', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    for (const fn of Object.values(toastMock)) fn.mockReset()
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (_url: string, config?: { params?: Record<string, unknown> }) => {
      const startDate = config?.params?.start_date
      if (startDate === '2026-12-10') {
        return { total: 1, data: [rec(101, 12, 1, '李四', '2026-12-10T00:00:00', 'late', '迟到10分')] }
      }
      if (startDate === '2026-12-11') {
        return { total: 1, data: [rec(102, 11, 1, '张三', '2026-12-11T00:00:00', 'absent', '病假')] }
      }
      return { total: 0, data: [] }
    })
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: 2, failed: 0, errors: [] } as never)
  })

  afterEach(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    cleanup()
    vi.restoreAllMocks()
    resetEChartsMock()
  })

  it('initializes roster from existing records/default status, adjusts per person and submits exact /batch payload', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const onSaved = vi.fn()
    renderDialog(
      <AttendanceBatchDialog
        open
        onOpenChange={onOpenChange}
        classes={classes}
        students={students}
        initialClassId={1}
        initialDate="2026-12-10"
        onSaved={onSaved}
      />,
    )
    const dialog = await screen.findByRole('dialog')
    const zhangSelect = await within(dialog).findByLabelText('张三 的考勤状态') as HTMLSelectElement
    const liSelect = within(dialog).getByLabelText('李四 的考勤状态') as HTMLSelectElement
    await waitFor(() => expect(liSelect.value).toBe('late'))
    expect(zhangSelect.value).toBe('present')
    expect((within(dialog).getByLabelText('李四 的备注') as HTMLInputElement).value).toBe('迟到10分')
    // Student from class 2 is not in roster.
    expect(within(dialog).queryByLabelText('王五 的考勤状态')).not.toBeInTheDocument()

    // Default status radio change updates new rows while keeping existing records' status.
    await user.click(within(dialog).getByRole('radio', { name: '缺勤' }))
    expect(zhangSelect.value).toBe('absent')
    expect(liSelect.value).toBe('late')

    // Explicit apply default to all overrides existing statuses too.
    await user.click(within(dialog).getByRole('button', { name: '应用默认状态到全班' }))
    expect(zhangSelect.value).toBe('absent')
    expect(liSelect.value).toBe('absent')

    // Per-person override on one student.
    await user.selectOptions(liSelect, 'leave')
    expect(liSelect.value).toBe('leave')

    await user.click(within(dialog).getByRole('button', { name: '确认批量设置' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
        attendances: [
          { student_no: '001', class_id: 1, date: '2026-12-10', status: 'absent', remark: '' },
          { student_no: '002', class_id: 1, date: '2026-12-10', status: 'leave', remark: '迟到10分' },
        ],
      }),
    )
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('成功设置 2 名学生'))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('requires class before submitting batch', async () => {
    const user = userEvent.setup()
    renderDialog(
      <AttendanceBatchDialog open onOpenChange={vi.fn()} classes={classes} students={students} />,
    )
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '确认批量设置' }))
    expect(await within(dialog).findByText('请选择班级')).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('reloads roster and existing records when class or date changes', async () => {
    const user = userEvent.setup()
    renderDialog(
      <AttendanceBatchDialog open onOpenChange={vi.fn()} classes={classes} students={students} initialDate="2026-12-10" />,
    )
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('选择班级'), '1')
    const liSelect = (await within(dialog).findByLabelText('李四 的考勤状态')) as HTMLSelectElement
    await waitFor(() => expect(liSelect.value).toBe('late'))

    fireEvent.change(within(dialog).getByLabelText('考勤日期'), { target: { value: '2026-12-11' } })
    await waitFor(() => {
      const zhang = within(dialog).getByLabelText('张三 的考勤状态') as HTMLSelectElement
      expect(zhang.value).toBe('absent')
    })
    expect((within(dialog).getByLabelText('张三 的备注') as HTMLInputElement).value).toBe('病假')
    expect(getSpy).toHaveBeenCalledWith(
      '/attendance',
      expect.objectContaining({
        params: expect.objectContaining({ class_id: 1, start_date: '2026-12-11', end_date: '2026-12-11' }),
      }),
    )
  })

  it('shows partial failure details inline and one warning toast without closing or double toasting', async () => {
    const user = userEvent.setup()
    postSpy.mockResolvedValueOnce({ success: 1, failed: 1, errors: ['第2行: 学号 002 导入失败'] } as never)
    const onOpenChange = vi.fn()
    const onSaved = vi.fn()
    renderDialog(
      <AttendanceBatchDialog
        open
        onOpenChange={onOpenChange}
        classes={classes}
        students={students}
        initialClassId={1}
        initialDate="2026-12-10"
        onSaved={onSaved}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByLabelText('张三 的考勤状态')
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    await waitFor(() => {
      const li = within(dialog).getByLabelText('李四 的考勤状态') as HTMLSelectElement
      expect(li.value).toBe('late')
    })

    await user.click(within(dialog).getByRole('button', { name: '确认批量设置' }))
    expect(await within(dialog).findByText('第2行: 学号 002 导入失败')).toBeInTheDocument()
    await waitFor(() =>
      expect(toastMock.warning).toHaveBeenCalledWith('部分保存失败：成功 1 条，失败 1 条'),
    )
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('shows HTTP failure detail inline and never calls toast.error', async () => {
    const user = userEvent.setup()
    postSpy.mockRejectedValueOnce({ response: { status: 403, data: { detail: '无权在该班级添加考勤' } } })
    renderDialog(
      <AttendanceBatchDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        students={students}
        initialClassId={1}
        initialDate="2026-12-10"
      />,
    )
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByLabelText('张三 的考勤状态')
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    await user.click(within(dialog).getByRole('button', { name: '确认批量设置' }))
    expect(await within(dialog).findByText('无权在该班级添加考勤')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('hides old roster and blocks submit while class/date refetch is pending (I1)', async () => {
    const user = userEvent.setup()
    const pendingResolvers: Array<(value: unknown) => void> = []
    getSpy.mockImplementation(async (_url: string, config?: { params?: Record<string, unknown> }) => {
      const cid = Number(config?.params?.class_id)
      const sd = String(config?.params?.start_date ?? '')
      if (cid === 1 && sd === '2026-12-10') {
        return { total: 1, data: [rec(101, 12, 1, '李四', '2026-12-10T00:00:00', 'late', '一班记录')] } as never
      }
      if (cid === 2 && sd === '2026-12-10') {
        return new Promise((resolve) => {
          pendingResolvers.push(resolve)
        }) as never
      }
      if (cid === 2 && sd === '2026-12-11') {
        return new Promise((resolve) => {
          pendingResolvers.push(resolve)
        }) as never
      }
      return { total: 0, data: [] } as never
    })
    postSpy.mockClear()

    renderDialog(
      <AttendanceBatchDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        students={students}
        initialClassId={1}
        initialDate="2026-12-10"
      />,
    )
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByLabelText('张三 的考勤状态')
    await waitFor(() =>
      expect((within(dialog).getByLabelText('李四 的考勤状态') as HTMLSelectElement).value).toBe('late'),
    )

    // Switch class to 2 while second GET hangs: old table must disappear and submit be disabled.
    fireEvent.change(within(dialog).getByLabelText('选择班级'), { target: { value: '2' } })
    const submitBtn = within(dialog).getByRole('button', { name: '确认批量设置' }) as HTMLButtonElement
    await waitFor(() => expect(submitBtn).toBeDisabled())
    expect(within(dialog).queryByLabelText('张三 的考勤状态')).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText('李四 的考勤状态')).not.toBeInTheDocument()

    fireEvent.click(submitBtn)
    const form = submitBtn.closest('form')
    if (form) fireEvent.submit(form)
    expect(postSpy).not.toHaveBeenCalled()

    // Resolve class 2 on D1 with 王五 absent record.
    await act(async () => {
      pendingResolvers[0]?.({
        total: 1,
        data: [rec(201, 21, 2, '王五', '2026-12-10T09:00:00', 'absent', '二班记录')],
      })
      await Promise.resolve()
      await Promise.resolve()
    })
    await within(dialog).findByLabelText('王五 的考勤状态')
    expect(within(dialog).queryByLabelText('张三 的考勤状态')).not.toBeInTheDocument()

    // Switch date to D2 while third GET hangs: also blocked.
    fireEvent.change(within(dialog).getByLabelText('考勤日期'), { target: { value: '2026-12-11' } })
    await waitFor(() => expect(submitBtn).toBeDisabled())
    expect(within(dialog).queryByLabelText('王五 的考勤状态')).not.toBeInTheDocument()
    fireEvent.click(submitBtn)
    expect(postSpy).not.toHaveBeenCalled()

    await act(async () => {
      pendingResolvers[1]?.({
        total: 1,
        data: [rec(202, 21, 2, '王五', '2026-12-11T08:00:00', 'leave', '事假一天')],
      })
      await Promise.resolve()
      await Promise.resolve()
    })
    await within(dialog).findByLabelText('王五 的考勤状态')
    await waitFor(() => expect(submitBtn).not.toBeDisabled())
    await user.click(submitBtn)
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
        attendances: [
          { student_no: '003', class_id: 2, date: '2026-12-11', status: 'leave', remark: '事假一天' },
        ],
      }),
    )
  })

  it('keeps manually edited unsaved status on radio change and applies uniform remark to payload (M5)', async () => {
    const user = userEvent.setup()
    postSpy.mockResolvedValueOnce({ success: 2, failed: 0, errors: [] } as never)
    renderDialog(
      <AttendanceBatchDialog
        open
        onOpenChange={vi.fn()}
        classes={classes}
        students={students}
        initialClassId={1}
        initialDate="2026-12-10"
      />,
    )
    const dialog = screen.getByRole('dialog')
    const zhangSelect = (await within(dialog).findByLabelText('张三 的考勤状态')) as HTMLSelectElement
    await waitFor(() =>
      expect((within(dialog).getByLabelText('李四 的考勤状态') as HTMLSelectElement).value).toBe('late'),
    )

    await user.selectOptions(zhangSelect, 'leave')
    expect(zhangSelect.value).toBe('leave')
    await user.click(within(dialog).getByRole('radio', { name: '缺勤' }))
    expect(zhangSelect.value).toBe('leave')
    expect((within(dialog).getByLabelText('李四 的考勤状态') as HTMLSelectElement).value).toBe('late')

    await user.click(within(dialog).getByRole('button', { name: '应用默认状态到全班' }))
    expect(zhangSelect.value).toBe('absent')
    expect((within(dialog).getByLabelText('李四 的考勤状态') as HTMLSelectElement).value).toBe('absent')

    fireEvent.change(within(dialog).getByLabelText('统一备注'), { target: { value: '流感停课' } })
    await user.click(within(dialog).getByRole('button', { name: '应用到全班备注' }))
    expect((within(dialog).getByLabelText('张三 的备注') as HTMLInputElement).value).toBe('流感停课')
    expect((within(dialog).getByLabelText('李四 的备注') as HTMLInputElement).value).toBe('流感停课')

    await user.click(within(dialog).getByRole('button', { name: '确认批量设置' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
        attendances: [
          { student_no: '001', class_id: 1, date: '2026-12-10', status: 'absent', remark: '流感停课' },
          { student_no: '002', class_id: 1, date: '2026-12-10', status: 'absent', remark: '流感停课' },
        ],
      }),
    )
  })
})

describe('AttendanceDayDialog', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    for (const fn of Object.values(toastMock)) fn.mockReset()
    getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      total: 1,
      data: [rec(50, 11, 1, '张三', '2026-12-10T00:00:00', 'absent', '事假')],
    } as never)
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: 2, failed: 0, errors: [] } as never)
  })

  afterEach(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    cleanup()
    vi.restoreAllMocks()
    resetEChartsMock()
  })

  it('builds day rows for class from existing records or default present and saves per-person payload', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const onSaved = vi.fn()
    const attendances = [rec(50, 11, 1, '张三', '2026-12-10T00:00:00', 'absent', '事假')]
    renderDialog(
      <AttendanceDayDialog
        open
        onOpenChange={onOpenChange}
        date="2026-12-10"
        classId={1}
        students={students}
        attendances={attendances}
        onSaved={onSaved}
      />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('录入当日考勤')).toBeInTheDocument()
    expect(within(dialog).getByText('2026-12-10 的考勤记录')).toBeInTheDocument()

    const zhangSelect = (await within(dialog).findByLabelText('张三 的考勤状态')) as HTMLSelectElement
    await waitFor(() => expect(zhangSelect.value).toBe('absent'))
    expect(within(dialog).queryByLabelText('王五 的考勤状态')).not.toBeInTheDocument()

    const liSelect = within(dialog).getByLabelText('李四 的考勤状态') as HTMLSelectElement
    expect(liSelect.value).toBe('present')
    await user.selectOptions(liSelect, 'late')
    fireEvent.change(within(dialog).getByLabelText('李四 的备注'), { target: { value: '迟到3分' } })

    await user.click(within(dialog).getByRole('button', { name: '保存考勤' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
        attendances: [
          { student_no: '001', class_id: 1, date: '2026-12-10', status: 'absent', remark: '事假' },
          { student_no: '002', class_id: 1, date: '2026-12-10', status: 'late', remark: '迟到3分' },
        ],
      }),
    )
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('考勤保存成功！2 条记录已更新'))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows Empty when class has no students and disables save', async () => {
    renderDialog(
      <AttendanceDayDialog open onOpenChange={vi.fn()} date="2026-12-10" classId={99} students={students} />,
    )
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('该班级没有学生')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '保存考勤' })).toBeDisabled()
  })

  it('shows inline missing-params message when classId is missing instead of posting', async () => {
    const user = userEvent.setup()
    getSpy.mockResolvedValue({ total: 0, data: [] } as never)
    renderDialog(
      <AttendanceDayDialog open onOpenChange={vi.fn()} date="2026-12-10" classId={null} students={students} />,
    )
    const dialog = screen.getByRole('dialog')
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    await user.click(within(dialog).getByRole('button', { name: '保存考勤' }))
    expect(await within(dialog).findByText('缺少必要参数')).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('shows backend row errors inline when batch returns success=0 without success toast', async () => {
    const user = userEvent.setup()
    postSpy.mockResolvedValueOnce({ success: 0, failed: 2, errors: ['第1行: 学号不存在'] } as never)
    renderDialog(
      <AttendanceDayDialog
        open
        onOpenChange={vi.fn()}
        date="2026-12-10"
        classId={1}
        students={students}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByLabelText('张三 的考勤状态')
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    await user.click(within(dialog).getByRole('button', { name: '保存考勤' }))
    expect(await within(dialog).findByText('第1行: 学号不存在')).toBeInTheDocument()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('preserves manually edited dirty rows when slow refetch resolves and submits local status (I5)', async () => {
    const user = userEvent.setup()
    let resolveFetch: ((value: unknown) => void) | null = null
    getSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        }) as never,
    )
    postSpy.mockResolvedValueOnce({ success: 2, failed: 0, errors: [] } as never)

    renderDialog(
      <AttendanceDayDialog
        open
        onOpenChange={vi.fn()}
        date="2026-12-10"
        classId={1}
        students={students}
        attendances={[rec(50, 12, 1, '李四', '2026-12-10T00:00:00', 'present', '初始备注')]}
      />,
    )
    const dialog = screen.getByRole('dialog')
    const liSelect = (await within(dialog).findByLabelText('李四 的考勤状态')) as HTMLSelectElement
    fireEvent.change(liSelect, { target: { value: 'late' } })
    fireEvent.change(within(dialog).getByLabelText('李四 的备注'), { target: { value: '本地手改' } })
    expect(liSelect.value).toBe('late')

    await act(async () => {
      resolveFetch?.({
        total: 2,
        data: [
          rec(50, 12, 1, '李四', '2026-12-10T00:00:00', 'present', '服务端旧值'),
          rec(51, 11, 1, '张三', '2026-12-10T09:00:00', 'absent', '服务端缺勤'),
        ],
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(liSelect.value).toBe('late')
    expect((within(dialog).getByLabelText('李四 的备注') as HTMLInputElement).value).toBe('本地手改')
    await waitFor(() =>
      expect((within(dialog).getByLabelText('张三 的考勤状态') as HTMLSelectElement).value).toBe('absent'),
    )

    await user.click(within(dialog).getByRole('button', { name: '保存考勤' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
        attendances: [
          { student_no: '001', class_id: 1, date: '2026-12-10', status: 'absent', remark: '服务端缺勤' },
          { student_no: '002', class_id: 1, date: '2026-12-10', status: 'late', remark: '本地手改' },
        ],
      }),
    )
  })

  it('does not reset local edits when parent attendances reference changes mid-edit (I5)', async () => {
    getSpy.mockResolvedValue({ total: 0, data: [] } as never)
    const first = [rec(50, 12, 1, '李四', '2026-12-10T00:00:00', 'present', '')]
    const { rerender } = renderDialog(
      <AttendanceDayDialog
        open
        onOpenChange={vi.fn()}
        date="2026-12-10"
        classId={1}
        students={students}
        attendances={first}
      />,
    )
    const liSelect = (await screen.findByLabelText('李四 的考勤状态')) as HTMLSelectElement
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    fireEvent.change(liSelect, { target: { value: 'leave' } })
    fireEvent.change(screen.getByLabelText('李四 的备注'), { target: { value: '病假本地' } })

    const second = [
      rec(50, 12, 1, '李四', '2026-12-10T00:00:00', 'absent', '父级新数组'),
      rec(99, 11, 1, '张三', '2026-12-10T00:00:00', 'late', ''),
    ]
    rerender(
      <AttendanceDayDialog
        open
        onOpenChange={vi.fn()}
        date="2026-12-10"
        classId={1}
        students={students}
        attendances={second}
      />,
    )
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect((screen.getByLabelText('李四 的考勤状态') as HTMLSelectElement).value).toBe('leave')
    expect((screen.getByLabelText('李四 的备注') as HTMLInputElement).value).toBe('病假本地')
  })

  it('keeps one editable row per student and shows duplicate-history notice (I2)', async () => {
    getSpy.mockResolvedValue({
      total: 3,
      data: [
        rec(1, 11, 1, '张三', '2026-12-10T09:30:00', 'late', '早上迟到'),
        rec(2, 11, 1, '张三', '2026-12-10T00:00:00', 'absent', '午夜缺勤'),
        rec(3, 12, 1, '李四', '2026-12-10T00:00:00', 'present', ''),
      ],
    } as never)
    renderDialog(
      <AttendanceDayDialog
        open
        onOpenChange={vi.fn()}
        date="2026-12-10"
        classId={1}
        students={students}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await waitFor(() =>
      expect((within(dialog).getByLabelText('张三 的考勤状态') as HTMLSelectElement).value).toBe('late'),
    )
    expect(within(dialog).getAllByLabelText('张三 的考勤状态')).toHaveLength(1)
    expect(
      within(dialog).getByText(
        '部分学生当日存在多条历史考勤记录，已按每生一条展示；保存将更新当日已有记录而非新增。',
      ),
    ).toBeInTheDocument()
  })

  it('keeps dialog open on partial success and calls onSaved once when closed (M1)', async () => {
    const user = userEvent.setup()
    postSpy.mockResolvedValueOnce({ success: 1, failed: 1, errors: ['第2行: 学号 002 失败'] } as never)
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog(
      <AttendanceDayDialog
        open
        onOpenChange={onOpenChange}
        date="2026-12-10"
        classId={1}
        students={students}
        onSaved={onSaved}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByLabelText('张三 的考勤状态')
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    await user.click(within(dialog).getByRole('button', { name: '保存考勤' }))
    expect(await within(dialog).findByText('第2行: 学号 002 失败')).toBeInTheDocument()
    expect(within(dialog).getByText('部分保存失败：成功 1 条，失败 1 条')).toBeInTheDocument()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(onSaved).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole('button', { name: '取消' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })
})

describe('AttendanceAnalysisDialog (shared EChart + backend stats)', () => {
  const sample = [
    rec(1, 11, 1, '张三', '2026-12-01T00:00:00', 'present', '', '七(1)班'),
    rec(2, 12, 1, '李四', '2026-12-01T00:00:00', 'absent', '', '七(1)班'),
    rec(3, 11, 1, '张三', '2026-12-02T00:00:00', 'present', '', '七(1)班'),
    rec(4, 21, 2, '王五', '2026-12-02T00:00:00', 'late', '', '七(2)班'),
  ]

  let getSpy: MockInstance<typeof apiClient.get>

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    for (const fn of Object.values(toastMock)) fn.mockReset()
    alertDialogMock.mockReset()
    alertDialogMock.mockResolvedValue(undefined)
    getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      total: 10,
      present: 8,
      absent: 1,
      late: 1,
      leave: 0,
      attendance_rate: 80,
    } as never)
  })

  afterEach(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    cleanup()
    vi.restoreAllMocks()
    resetEChartsMock()
  })

  it('renders 3 charts via shared EChart, keeps 3 instances across tab switches, and disposes all on close', async () => {
    const user = userEvent.setup()
    const { rerender } = renderDialog(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={sample} classes={classes} students={students} />,
    )
    expect(echartsMockInitCalls()).toBe(3)
    expect(echartsMockInstances).toHaveLength(3)
    for (const inst of echartsMockInstances) {
      expect(inst.setOption).toHaveBeenCalledTimes(1)
    }

    await user.click(screen.getByRole('tab', { name: '班级对比' }))
    await user.click(screen.getByRole('tab', { name: '考勤趋势' }))
    await user.click(screen.getByRole('tab', { name: '考勤统计' }))
    expect(echartsMockInitCalls()).toBe(3)

    rerender(
      <AttendanceAnalysisDialog open={false} onOpenChange={vi.fn()} attendances={sample} classes={classes} students={students} />,
    )
    for (const inst of echartsMockInstances) {
      expect(inst.dispose).toHaveBeenCalledTimes(1)
    }
  })

  it('updates EChart options on attendances prop change without re-init and shows Empty when empty', async () => {
    const { rerender } = renderDialog(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={sample} classes={classes} students={students} />,
    )
    expect(echartsMockInitCalls()).toBe(3)
    const pieInstance = echartsMockInstances[0]

    const next = [...sample, rec(5, 12, 1, '李四', '2026-12-03T00:00:00', 'present', '', '七(1)班')]
    rerender(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={next} classes={classes} students={students} />,
    )
    expect(echartsMockInitCalls()).toBe(3)
    expect(pieInstance.setOption).toHaveBeenCalledTimes(2)
    const lastOption = pieInstance.setOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ data: Array<{ value: number }> }>
    }
    expect(lastOption.series[0].data[0].value).toBe(3)

    rerender(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={[]} classes={classes} students={students} />,
    )
    expect(screen.getAllByText('暂无可用于图表分析的数据').length).toBeGreaterThan(0)
  })

  it('shows Empty states and initializes no charts when dialog has no attendance records', () => {
    renderDialog(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={[]} classes={classes} students={students} />,
    )
    expect(echartsMockInitCalls()).toBe(0)
    expect(screen.getAllByText('暂无可用于图表分析的数据').length).toBeGreaterThan(0)
  })

  it('abnormal tab renders counts, Empty when none, and opens alertDialog with safe ReactNode message', async () => {
    const user = userEvent.setup()
    renderDialog(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={sample} classes={classes} students={students} />,
    )
    await user.click(screen.getByRole('tab', { name: '考勤异常' }))
    expect(await screen.findByText('发现 2 名学生存在考勤异常')).toBeInTheDocument()

    const row = screen.getByRole('row', { name: /李四/ })
    await user.click(within(row).getByRole('button', { name: '查看详情' }))
    expect(alertDialogMock).toHaveBeenCalledTimes(1)
    const callArg = alertDialogMock.mock.calls[0][0] as { title: string; message: unknown; confirmText?: string }
    expect(callArg.title).toBe('学生考勤详情')
    expect(typeof callArg.message).toBe('object') // React element, never raw HTML string

    cleanup()
    resetEChartsMock()
    renderDialog(
      <AttendanceAnalysisDialog
        open
        onOpenChange={vi.fn()}
        attendances={[rec(1, 11, 1, '张三', '2026-12-01', 'present')]}
        classes={classes}
        students={students}
      />,
    )
    await user.click(screen.getByRole('tab', { name: '考勤异常' }))
    expect(await screen.findByText('暂无考勤异常记录')).toBeInTheDocument()
  })

  it('class statistics tab queries exact endpoint with start_date/end_date params and renders stats or Empty', async () => {
    const user = userEvent.setup()
    renderDialog(
      <AttendanceAnalysisDialog
        open
        onOpenChange={vi.fn()}
        attendances={sample}
        classes={classes}
        students={students}
        defaultClassId={1}
      />,
    )
    await user.click(screen.getByRole('tab', { name: '班级统计' }))
    fireEvent.change(screen.getByLabelText('班级统计开始日期'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('班级统计结束日期'), { target: { value: '2026-12-31' } })
    await user.click(screen.getByRole('button', { name: '查询班级统计' }))

    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance/statistics/class/1', {
        params: { start_date: '2026-12-01', end_date: '2026-12-31' },
      }),
    )
    expect(await screen.findByText('80')).toBeInTheDocument()

    getSpy.mockResolvedValueOnce({ total: 0, present: 0, absent: 0, late: 0, leave: 0, attendance_rate: 0 } as never)
    await user.click(screen.getByRole('button', { name: '查询班级统计' }))
    expect(await screen.findByText('所选范围内暂无考勤统计数据')).toBeInTheDocument()
  })

  it('class statistics HTTP error renders inline detail without toast.error', async () => {
    const user = userEvent.setup()
    getSpy.mockRejectedValueOnce({ response: { status: 403, data: { detail: '无权访问该班级' } } })
    renderDialog(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={sample} classes={classes} students={students} defaultClassId={1} />,
    )
    await user.click(screen.getByRole('tab', { name: '班级统计' }))
    await user.click(screen.getByRole('button', { name: '查询班级统计' }))
    expect(await screen.findByText('无权访问该班级')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('student statistics tab queries exact endpoint with start_date/end_date params and renders stats', async () => {
    const user = userEvent.setup()
    getSpy.mockResolvedValueOnce({ total: 5, present: 4, absent: 0, late: 1, leave: 0, attendance_rate: 80 } as never)
    renderDialog(
      <AttendanceAnalysisDialog open onOpenChange={vi.fn()} attendances={sample} classes={classes} students={students} />,
    )
    await user.click(screen.getByRole('tab', { name: '学生统计' }))
    await user.selectOptions(screen.getByLabelText('统计学生'), '12')
    fireEvent.change(screen.getByLabelText('学生统计开始日期'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('学生统计结束日期'), { target: { value: '2026-12-31' } })
    await user.click(screen.getByRole('button', { name: '查询学生统计' }))

    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance/statistics/student/12', {
        params: { start_date: '2026-12-01', end_date: '2026-12-31' },
      }),
    )
    expect(await screen.findByText('80')).toBeInTheDocument()
  })

  it('clears class stats on dropdown change and on reopen with changed defaultClassId (M6)', async () => {
    const user = userEvent.setup()
    getSpy.mockResolvedValue({ total: 10, present: 8, absent: 1, late: 1, leave: 0, attendance_rate: 80 } as never)
    const { rerender } = renderDialog(
      <AttendanceAnalysisDialog
        open
        onOpenChange={vi.fn()}
        attendances={sample}
        classes={classes}
        students={students}
        defaultClassId={1}
      />,
    )
    await user.click(screen.getByRole('tab', { name: '班级统计' }))
    await user.click(screen.getByRole('button', { name: '查询班级统计' }))
    expect(await screen.findByText('总记录数')).toBeInTheDocument()
    expect(screen.getByText(/统计对象：七\(1\)班/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('统计班级'), { target: { value: '2' } })
    expect(screen.queryByText('总记录数')).not.toBeInTheDocument()
    expect(screen.queryByText(/统计对象：/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '查询班级统计' }))
    expect(await screen.findByText('总记录数')).toBeInTheDocument()

    rerender(
      <AttendanceAnalysisDialog
        open={false}
        onOpenChange={vi.fn()}
        attendances={sample}
        classes={classes}
        students={students}
        defaultClassId={2}
      />,
    )
    rerender(
      <AttendanceAnalysisDialog
        open
        onOpenChange={vi.fn()}
        attendances={sample}
        classes={classes}
        students={students}
        defaultClassId={2}
      />,
    )
    expect(screen.queryByText('总记录数')).not.toBeInTheDocument()
    expect((screen.getByLabelText('统计班级') as HTMLSelectElement).value).toBe('2')
  })

  it('clears student stats and error when switching student dropdown (M6)', async () => {
    const user = userEvent.setup()
    getSpy.mockResolvedValue({ total: 4, present: 3, absent: 1, late: 0, leave: 0, attendance_rate: 75 } as never)
    renderDialog(
      <AttendanceAnalysisDialog
        open
        onOpenChange={vi.fn()}
        attendances={sample}
        classes={classes}
        students={students}
      />,
    )
    await user.click(screen.getByRole('tab', { name: '学生统计' }))
    await user.selectOptions(screen.getByLabelText('统计学生'), '12')
    await user.click(screen.getByRole('button', { name: '查询学生统计' }))
    expect(await screen.findByText('总记录数')).toBeInTheDocument()
    expect(screen.getByText(/统计对象：李四/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('统计学生'), { target: { value: '11' } })
    expect(screen.queryByText('总记录数')).not.toBeInTheDocument()
    expect(screen.queryByText(/统计对象：李四/)).not.toBeInTheDocument()
  })
})
