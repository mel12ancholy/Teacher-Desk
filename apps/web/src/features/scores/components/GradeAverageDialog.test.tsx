import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import GradeAverageDialog from './GradeAverageDialog'

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock }
})

const semesters = [
  { id: 1, name: '2026-1', year: 2026 },
  { id: 2, name: '2026-2', year: 2026 },
]
const scoreSubjects = [
  { id: 11, name: '语文', full_score: 100 },
  { id: 12, name: '数学', full_score: 120 },
]

function renderDialog(overrides: Partial<ComponentProps<typeof GradeAverageDialog>> = {}) {
  const props: ComponentProps<typeof GradeAverageDialog> = {
    open: true,
    onOpenChange: vi.fn(),
    semesters,
    scoreSubjects,
    presetSemester: '2026-1',
    presetExamType: '期中考试',
    onSaved: vi.fn(),
    ...overrides,
  }
  const utils = renderWithProviders(<GradeAverageDialog {...props} />)
  return { ...utils, props }
}

describe('GradeAverageDialog', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let deleteSpy: MockInstance<typeof apiClient.delete>
  let examDatesValue: string[]
  let gradeAveragesValue: Array<{ id?: number; subject_id: number; avg_score: number }>

  beforeEach(() => {
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()
    examDatesValue = ['2026-11-20', '2026-10-15']
    gradeAveragesValue = []
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/scores/exam-dates') {
        return Promise.resolve(examDatesValue)
      }
      if (url === '/scores/grade-averages') {
        const date = config?.params?.exam_date
        if (date === '2026-10-15') {
          return Promise.resolve([{ id: 9, subject_id: 11, avg_score: 88 }])
        }
        return Promise.resolve(gradeAveragesValue)
      }
      return Promise.resolve([])
    })
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      message: '已保存 2 科年级平均分',
      saved: 2,
    })
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: '删除成功' })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses preset semester/exam type, fetches dates, picks newest first and backfills saved averages (incl. 0)', async () => {
    gradeAveragesValue = [
      { id: 1, subject_id: 11, avg_score: 76.5 },
      { id: 2, subject_id: 12, avg_score: 0 },
    ]
    renderDialog()
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: '年级单科平均分录入' })).toBeInTheDocument()

    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/exam-dates', {
        params: { semester: '2026-1', exam_type: '期中考试' },
      }),
    )
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        params: { semester: '2026-1', exam_type: '期中考试', exam_date: '2026-11-20' },
      }),
    )
    expect(screen.getByRole('radio', { name: '2026-11-20' })).toBeChecked()

    await waitFor(() => {
      expect(within(screen.getByTestId('grade-avg-row-11')).getByRole('spinbutton')).toHaveValue('76.5')
    })
    expect(within(screen.getByTestId('grade-avg-row-12')).getByRole('spinbutton')).toHaveValue('0')
    expect(within(screen.getByTestId('grade-avg-row-11')).getByText('100')).toBeInTheDocument()
    expect(within(screen.getByTestId('grade-avg-row-12')).getByText('120')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '保存（2 科）' })).toBeEnabled()
  })

  it('defaults semester to first semester, disables save until conditions complete and shows both empty texts', async () => {
    const { rerender } = renderDialog({ presetSemester: '', presetExamType: '', scoreSubjects: [] })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText('学期')).toHaveValue('2026-1')
    expect(within(dialog).getByLabelText('考试类型')).toHaveValue('')
    expect(screen.getByText('请先选择学期、考试类型和考试日期')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /保存（/ })).toBeDisabled()
    expect(getSpy).not.toHaveBeenCalledWith('/scores/exam-dates', expect.anything())

    // Changing exam type (or semester) triggers exam-date fetch with current condition pair.
    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '期末考试' } })
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/exam-dates', {
        params: { semester: '2026-1', exam_type: '期末考试' },
      }),
    )
    await screen.findByText('该班级暂无成绩相关科目')
    expect(within(dialog).getByRole('button', { name: '保存（0 科）' })).toBeEnabled()

    rerender(<div />)
  })

  it('shows no-records hint when exam-dates is empty and allows manual date selection to load existing values', async () => {
    examDatesValue = []
    renderDialog()
    await screen.findByText('该学期+考试类型下暂无成绩记录')
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /保存（/ })).toBeDisabled()

    gradeAveragesValue = [{ id: 3, subject_id: 12, avg_score: 81.25 }]
    fireEvent.change(within(dialog).getByLabelText('或手动选择其他日期'), {
      target: { value: '2026-12-01' },
    })
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        params: { semester: '2026-1', exam_type: '期中考试', exam_date: '2026-12-01' },
      }),
    )
    await waitFor(() =>
      expect(within(screen.getByTestId('grade-avg-row-12')).getByRole('spinbutton')).toHaveValue('81.25'),
    )
  })

  it('clicking a different exam date radio reloads averages for that date', async () => {
    gradeAveragesValue = [{ id: 1, subject_id: 11, avg_score: 70 }]
    renderDialog()
    const row = await screen.findByTestId('grade-avg-row-11')
    await waitFor(() => expect(within(row).getByRole('spinbutton')).toHaveValue('70'))

    await userEvent.setup().click(screen.getByRole('radio', { name: '2026-10-15' }))
    await waitFor(() => expect(within(row).getByRole('spinbutton')).toHaveValue('88'))
    expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
      params: { semester: '2026-1', exam_type: '期中考试', exam_date: '2026-10-15' },
    })
  })

  it('InputNumber clear emits null without snapping to 1, and save posts only non-null items including 0', async () => {
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog({ onSaved, onOpenChange })
    const dialog = screen.getByRole('dialog')

    const row11 = await screen.findByTestId('grade-avg-row-11')
    const row12 = screen.getByTestId('grade-avg-row-12')
    await waitFor(() => expect(screen.getByRole('radio', { name: '2026-11-20' })).toBeChecked())

    const spin11 = within(row11).getByRole('spinbutton')
    fireEvent.change(spin11, { target: { value: '80' } })
    expect(screen.getByRole('button', { name: '保存（1 科）' })).toBeEnabled()

    // Clear back to null: draft stays empty, count drops, not snapped to 1 or 0.
    fireEvent.change(spin11, { target: { value: '' } })
    expect(spin11).toHaveValue('')
    expect(screen.getByRole('button', { name: '保存（0 科）' })).toBeEnabled()

    fireEvent.change(spin11, { target: { value: '75.5' } })
    fireEvent.change(within(row12).getByRole('spinbutton'), { target: { value: '0' } })
    await userEvent.setup().click(screen.getByRole('button', { name: '保存（2 科）' }))

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        semester: '2026-1',
        exam_type: '期中考试',
        exam_date: '2026-11-20',
        items: [
          { subject_id: 11, avg_score: 75.5 },
          { subject_id: 12, avg_score: 0 },
        ],
      }),
    )
    expect(toastMock.success).toHaveBeenCalledWith('已保存 2 科年级平均分')
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('blocks negative averages client-side with toast.warning and inline alert without POSTing', async () => {
    renderDialog()
    await screen.findByTestId('grade-avg-row-11')
    await waitFor(() => expect(screen.getByRole('radio', { name: '2026-11-20' })).toBeChecked())
    const dialog = screen.getByRole('dialog')

    fireEvent.change(within(screen.getByTestId('grade-avg-row-11')).getByRole('spinbutton'), {
      target: { value: '-1' },
    })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（1 科）' }))

    await screen.findByText('年级平均分不能为负')
    expect(toastMock.warning).toHaveBeenCalled()
    expect(postSpy).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows backend 400 detail inline on save rejection and keeps dialog open without toast.error', async () => {
    const detail = '年级平均分保存校验失败详情'
    postSpy.mockRejectedValueOnce({ response: { status: 400, data: { detail } } })
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog({ onSaved, onOpenChange })
    const dialog = screen.getByRole('dialog')

    fireEvent.change(within(screen.getByTestId('grade-avg-row-11')).getByRole('spinbutton'), {
      target: { value: '70' },
    })
    await waitFor(() => expect(screen.getByRole('radio', { name: '2026-11-20' })).toBeChecked())
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（1 科）' }))

    await screen.findByText(detail)
    expect(onSaved).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('resets dirty values and refetches dates when closed and reopened with new preset exam type', async () => {
    const onOpenChange = vi.fn()
    const { rerender } = renderDialog({ onOpenChange })
    await screen.findByTestId('grade-avg-row-11')
    fireEvent.change(within(screen.getByTestId('grade-avg-row-11')).getByRole('spinbutton'), {
      target: { value: '55' },
    })

    const base = {
      open: false,
      onOpenChange,
      semesters,
      scoreSubjects,
      onSaved: vi.fn(),
    }
    gradeAveragesValue = [{ id: 5, subject_id: 11, avg_score: 88 }]
    rerender(<GradeAverageDialog {...base} presetSemester="2026-2" presetExamType="模拟考试" />)
    rerender(<GradeAverageDialog {...base} open presetSemester="2026-2" presetExamType="模拟考试" />)

    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/exam-dates', {
        params: { semester: '2026-2', exam_type: '模拟考试' },
      }),
    )
    await waitFor(() => {
      const spin = within(screen.getByTestId('grade-avg-row-11')).getByRole('spinbutton')
      expect(spin).toHaveValue('88') // freshly loaded average, never stale dirty 55
    })
  })

  it('I-4: exam type uses Input + datalist, supports custom type with 300ms debounce (no per-keystroke fetch)', async () => {
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/exam-dates', {
        params: { semester: '2026-1', exam_type: '期中考试' },
      }),
    )

    const input = within(dialog).getByLabelText('考试类型')
    expect(input.tagName).toBe('INPUT')
    const listId = input.getAttribute('list')
    expect(listId).toBeTruthy()
    const datalist = document.getElementById(listId as string)
    expect(datalist?.tagName.toLowerCase()).toBe('datalist')
    expect(Array.from(datalist?.querySelectorAll('option') ?? []).map((o) => o.getAttribute('value'))).toEqual([
      '期中考试',
      '期末考试',
      '月考',
      '测验',
      '模拟考试',
    ])

    getSpy.mockClear()
    fireEvent.change(input, { target: { value: '折' } })
    fireEvent.change(input, { target: { value: '折算' } })
    fireEvent.change(input, { target: { value: '折算考试' } })
    expect(input).toHaveValue('折算考试')
    // Immediately after rapid typing, no request fired per keystroke.
    expect(getSpy).not.toHaveBeenCalledWith('/scores/exam-dates', expect.anything())

    await waitFor(
      () =>
        expect(getSpy).toHaveBeenCalledWith('/scores/exam-dates', {
          params: { semester: '2026-1', exam_type: '折算考试' },
        }),
      { timeout: 2000 },
    )
    const dateCalls = getSpy.mock.calls.filter((c) => c[0] === '/scores/exam-dates')
    expect(dateCalls.length).toBe(1)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('I-6: clearing an existing id row DELETEs it while 0 is kept in POST items and never deleted', async () => {
    gradeAveragesValue = [
      { id: 7, subject_id: 11, avg_score: 80 },
      { id: 8, subject_id: 12, avg_score: 85 },
    ]
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog({ onSaved, onOpenChange })
    const dialog = screen.getByRole('dialog')

    const row11 = await screen.findByTestId('grade-avg-row-11')
    const row12 = screen.getByTestId('grade-avg-row-12')
    await waitFor(() => expect(within(row11).getByRole('spinbutton')).toHaveValue('80'))
    await waitFor(() => expect(within(row12).getByRole('spinbutton')).toHaveValue('85'))

    fireEvent.change(within(row11).getByRole('spinbutton'), { target: { value: '' } })
    fireEvent.change(within(row12).getByRole('spinbutton'), { target: { value: '0' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（1 科）' }))

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(postSpy).toHaveBeenCalledWith('/scores/grade-averages', {
      semester: '2026-1',
      exam_type: '期中考试',
      exam_date: '2026-11-20',
      items: [{ subject_id: 12, avg_score: 0 }],
    })
    expect(deleteSpy).toHaveBeenCalledTimes(1)
    expect(deleteSpy).toHaveBeenCalledWith('/scores/grade-averages/7')
    expect(deleteSpy).not.toHaveBeenCalledWith('/scores/grade-averages/8')
    expect(toastMock.success).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('I-6: when all non-null items are cleared it skips POST and serially DELETEs existing ids', async () => {
    gradeAveragesValue = [
      { id: 7, subject_id: 11, avg_score: 80 },
      { id: 8, subject_id: 12, avg_score: 85 },
    ]
    let resolveFirstDelete!: (value: { message: string }) => void
    deleteSpy
      .mockImplementationOnce(
        () =>
          new Promise<{ message: string }>((resolve) => {
            resolveFirstDelete = resolve
          }),
      )
      .mockResolvedValueOnce({ message: '删除成功' })
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog({ onSaved, onOpenChange })
    const dialog = screen.getByRole('dialog')

    const row11 = await screen.findByTestId('grade-avg-row-11')
    const row12 = screen.getByTestId('grade-avg-row-12')
    await waitFor(() => expect(within(row11).getByRole('spinbutton')).toHaveValue('80'))
    await waitFor(() => expect(within(row12).getByRole('spinbutton')).toHaveValue('85'))

    fireEvent.change(within(row11).getByRole('spinbutton'), { target: { value: '' } })
    fireEvent.change(within(row12).getByRole('spinbutton'), { target: { value: '' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（0 科）' }))

    // Only the first DELETE starts; second waits serially for the first to finish.
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(1))
    expect(deleteSpy.mock.calls[0]).toEqual(['/scores/grade-averages/7'])
    expect(postSpy).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)

    resolveFirstDelete({ message: '删除成功' })
    await act(async () => {
      await Promise.resolve()
    })
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(2))
    expect(deleteSpy.mock.calls[1]).toEqual(['/scores/grade-averages/8'])

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postSpy).not.toHaveBeenCalled()
    expect(toastMock.success).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('I-6: DELETE failure realigns rows via listGradeAverages, keeps dialog open and never toasts success', async () => {
    gradeAveragesValue = [
      { id: 7, subject_id: 11, avg_score: 80 },
      { id: 8, subject_id: 12, avg_score: 85 },
    ]
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog({ onSaved, onOpenChange })
    const dialog = screen.getByRole('dialog')

    const row11 = await screen.findByTestId('grade-avg-row-11')
    await waitFor(() => expect(within(row11).getByRole('spinbutton')).toHaveValue('80'))
    await waitFor(() => expect(within(screen.getByTestId('grade-avg-row-12')).getByRole('spinbutton')).toHaveValue('85'))

    const gaCallsBefore = getSpy.mock.calls.filter(
      (c) => c[0] === '/scores/grade-averages',
    ).length
    deleteSpy.mockImplementationOnce(() => {
      // Simulate server state after POST succeeded but DELETE failed: row 12 now 90 on server, row 11 still 80.
      gradeAveragesValue = [
        { id: 7, subject_id: 11, avg_score: 80 },
        { id: 8, subject_id: 12, avg_score: 90 },
      ]
      return Promise.reject({ response: { status: 400, data: { detail: '删除年级均分失败详情' } } })
    })

    fireEvent.change(within(row11).getByRole('spinbutton'), { target: { value: '' } })
    fireEvent.change(within(screen.getByTestId('grade-avg-row-12')).getByRole('spinbutton'), {
      target: { value: '90' },
    })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（1 科）' }))

    await screen.findByText('删除年级均分失败详情')
    const gaCallsAfter = getSpy.mock.calls.filter((c) => c[0] === '/scores/grade-averages').length
    expect(gaCallsAfter).toBeGreaterThan(gaCallsBefore)
    await waitFor(() =>
      expect(
        within(screen.getByTestId('grade-avg-row-11')).getByRole('spinbutton'),
      ).toHaveValue('80'),
    )
    expect(within(screen.getByTestId('grade-avg-row-12')).getByRole('spinbutton')).toHaveValue('90')
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('M-4: allows boundary 300 but rejects 301 and 999 inline with toast.warning and no POST', async () => {
    const onSaved = vi.fn()
    const onOpenChange = vi.fn()
    renderDialog({ onSaved, onOpenChange })
    const dialog = screen.getByRole('dialog')
    const row11 = await screen.findByTestId('grade-avg-row-11')
    await waitFor(() => expect(screen.getByRole('radio', { name: '2026-11-20' })).toBeChecked())
    const spin11 = within(row11).getByRole('spinbutton')

    fireEvent.change(spin11, { target: { value: '301' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（1 科）' }))
    await screen.findByText('年级平均分必须在 0-300 之间')
    expect(postSpy).not.toHaveBeenCalled()
    expect(toastMock.warning).toHaveBeenCalled()

    fireEvent.change(spin11, { target: { value: '999' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（1 科）' }))
    expect(postSpy).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()

    fireEvent.change(spin11, { target: { value: '300' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '保存（1 科）' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        semester: '2026-1',
        exam_type: '期中考试',
        exam_date: '2026-11-20',
        items: [{ subject_id: 11, avg_score: 300 }],
      }),
    )
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(onSaved).toHaveBeenCalledTimes(1)
  })
})
