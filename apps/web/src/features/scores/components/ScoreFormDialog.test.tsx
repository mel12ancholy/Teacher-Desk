import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import ScoreFormDialog from './ScoreFormDialog'
import type { ScoreRecord } from '../types'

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
const semesters = [
  { id: 2, name: '2026-2', year: 2026 },
  { id: 1, name: '2026-1', year: 2026 },
]
const subjects = [
  { id: 11, name: '语文', full_score: 100 },
  { id: 12, name: '数学', full_score: 120 },
  { id: 13, name: '体育', full_score: 100 },
]
const students = [
  { id: 101, name: '张三', student_no: '001', class_id: 1, class_name: '高一(1)班' },
  { id: 102, name: '李四', student_no: '002', class_id: 2, class_name: '高一(2)班' },
]
const examTypeFullScores = [
  { id: 1, subject_id: 12, subject_name: '数学', exam_type: '模拟考试', full_score: 150 },
]

const classSubjects = [
  { id: 1, class_id: 1, subject_id: 11, subject_name: '语文', is_teaching: true, is_score_related: true },
  { id: 2, class_id: 1, subject_id: 12, subject_name: '数学', is_teaching: true, is_score_related: true },
  { id: 3, class_id: 1, subject_id: 13, subject_name: '体育', is_teaching: true, is_score_related: false },
  { id: 4, class_id: 2, subject_id: 12, subject_name: '数学', is_teaching: true, is_score_related: true },
]

const editingRow: ScoreRecord = {
  id: 55,
  student_id: 101,
  subject_id: 12,
  class_id: 1,
  score: 115,
  exam_type: '期中考试',
  exam_date: '2026-11-05',
  semester: '2026-2',
  student_name: '张三',
  subject_name: '数学',
  full_score: 120,
}

function renderDialog(overrides: Partial<ComponentProps<typeof ScoreFormDialog>> = {}) {
  const props: ComponentProps<typeof ScoreFormDialog> = {
    open: true,
    onOpenChange: vi.fn(),
    isEdit: false,
    editingRow: null,
    students,
    subjects,
    semesters,
    classes,
    defaultClassId: null,
    examTypeFullScores,
    sessionScores: [],
    onSubmit: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
  const utils = renderWithProviders(<ScoreFormDialog {...props} />)
  return { ...utils, props }
}

describe('ScoreFormDialog', () => {
  let getSpy: MockInstance<typeof apiClient.get>

  beforeEach(() => {
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string) => {
      if (url === '/subjects/class/1') return Promise.resolve(classSubjects.filter((c) => c.class_id === 1))
      if (url === '/subjects/class/2') return Promise.resolve(classSubjects.filter((c) => c.class_id === 2))
      return Promise.resolve([])
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('initializes create form with legacy defaults and disables subject until student selected', async () => {
    renderDialog({ defaultClassId: 2 })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: '录入成绩' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('学生')).toHaveValue('')
    expect(within(dialog).getByLabelText('科目')).toBeDisabled()
    expect(within(dialog).getByLabelText('成绩')).toHaveValue('0')
    expect(within(dialog).getByLabelText('考试类型')).toHaveValue('期中考试')
    expect(within(dialog).getByLabelText('学期')).toHaveValue('2026-2')
    expect(within(dialog).getByLabelText('考试日期')).toHaveValue('')
  })

  it('selecting student loads class score-related subjects only and excludes non-score subjects', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')

    await user.selectOptions(within(dialog).getByLabelText('学生'), '101')
    await waitFor(() => expect(getSpy).toHaveBeenCalledWith('/subjects/class/1'))

    const subjectSelect = within(dialog).getByLabelText('科目') as HTMLSelectElement
    await waitFor(() => expect(subjectSelect).not.toBeDisabled())
    await waitFor(() => {
      const optionValues = Array.from(subjectSelect.options).map((o) => o.value)
      expect(optionValues).toContain('11')
      expect(optionValues).toContain('12')
      expect(optionValues).not.toContain('13')
    })
  })

  it('clears invalid subject when switching to a student whose class lacks that subject', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')

    await user.selectOptions(within(dialog).getByLabelText('学生'), '101')
    await waitFor(async () => {
      const values = Array.from((within(dialog).getByLabelText('科目') as HTMLSelectElement).options).map((o) => o.value)
      expect(values).toContain('11')
    })
    await user.selectOptions(within(dialog).getByLabelText('科目'), '11')
    expect(within(dialog).getByLabelText('科目')).toHaveValue('11')

    // Student 102 belongs to class 2 where only subject 12 (数学) is score-related; subject 11 invalid.
    await user.selectOptions(within(dialog).getByLabelText('学生'), '102')
    await waitFor(() => expect(within(dialog).getByLabelText('科目')).toHaveValue(''))
    await waitFor(() => expect(getSpy).toHaveBeenCalledWith('/subjects/class/2'))
  })

  it('edit mode backfills row fields, disables student and shows row effective full score', async () => {
    renderDialog({ isEdit: true, editingRow })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: '编辑成绩' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('学生')).toBeDisabled()
    expect(within(dialog).getByLabelText('学生')).toHaveValue('101')
    expect(within(dialog).getByLabelText('成绩')).toHaveValue('115')
    expect(within(dialog).getByLabelText('考试类型')).toHaveValue('期中考试')
    expect(within(dialog).getByLabelText('考试日期')).toHaveValue('2026-11-05')
    expect(within(dialog).getByLabelText('学期')).toHaveValue('2026-2')
    await waitFor(() => expect(within(dialog).getByLabelText('科目')).toHaveValue('12'))
    expect(screen.getByTestId('full-score-hint')).toHaveTextContent('120')
  })

  it('resolves create full score by priority (session 160 > exam type 150 > subject 120 > 100)', async () => {
    const sessionRow: ScoreRecord = {
      ...editingRow,
      id: 77,
      exam_type: '模拟考试',
      exam_date: '2026-11-20',
      full_score: 160,
    }
    renderDialog({ sessionScores: [sessionRow] })
    const dialog = screen.getByRole('dialog')
    await userEvent.setup().selectOptions(within(dialog).getByLabelText('学生'), '101')

    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '模拟考试' } })
    await waitFor(() => expect(within(dialog).getByLabelText('科目')).not.toBeDisabled())
    await userEvent.setup().selectOptions(within(dialog).getByLabelText('科目'), '12')
    // Before exam date chosen, exam type default (150) applies (session instance needs matching date).
    expect(screen.getByTestId('full-score-hint')).toHaveTextContent('150')

    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-11-20' } })
    await waitFor(() => expect(screen.getByTestId('full-score-hint')).toHaveTextContent('160'))

    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-11-21' } })
    await waitFor(() => expect(screen.getByTestId('full-score-hint')).toHaveTextContent('150'))

    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '期中考试' } })
    await waitFor(() => expect(screen.getByTestId('full-score-hint')).toHaveTextContent('120'))
  })

  it('blocks null, negative and over-full-score values while accepting 0, fullScore and decimals', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    renderDialog({ isEdit: true, editingRow, onSubmit }) // full_score = 120
    const dialog = screen.getByRole('dialog')
    const scoreInput = within(dialog).getByLabelText('成绩')
    const submit = within(dialog).getByRole('button', { name: '确定' })

    // Clear to null -> required error, InputNumber stays empty (does not jump back to 1/0).
    fireEvent.change(scoreInput, { target: { value: '' } })
    expect(scoreInput).toHaveValue('')
    await user.click(submit)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(within(dialog).getByText('请输入成绩')).toBeInTheDocument()

    // Over full score 120.5 -> blocked
    fireEvent.change(scoreInput, { target: { value: '120.5' } })
    await user.click(submit)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(within(dialog).getByText('成绩必须在 0-120 之间（本场满分 120）')).toBeInTheDocument()

    // Negative -> blocked
    fireEvent.change(scoreInput, { target: { value: '-1' } })
    await user.click(submit)
    expect(onSubmit).not.toHaveBeenCalled()

    // Exactly full score 120 -> valid
    fireEvent.change(scoreInput, { target: { value: '120' } })
    await user.click(submit)
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ score: 120 }))

    // Decimal 119.5 -> valid
    fireEvent.change(scoreInput, { target: { value: '119.5' } })
    await user.click(submit)
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ score: 119.5 }))

    // Boundary 0 -> valid
    fireEvent.change(scoreInput, { target: { value: '0' } })
    await user.click(submit)
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(3))
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ score: 0 }))
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('emits full form values and closes dialog after async onSubmit resolves', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onOpenChange = vi.fn()
    renderDialog({ onSubmit, onOpenChange, defaultClassId: 1 })
    const dialog = screen.getByRole('dialog')

    await user.selectOptions(within(dialog).getByLabelText('学生'), '101')
    await waitFor(async () => {
      const values = Array.from((within(dialog).getByLabelText('科目') as HTMLSelectElement).options).map((o) => o.value)
      expect(values).toContain('12')
    })
    await user.selectOptions(within(dialog).getByLabelText('科目'), '12')
    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '98.5' } })
    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-11-06' } })

    await user.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      student_id: 101,
      subject_id: 12,
      class_id: 1,
      score: 98.5,
      exam_type: '期中考试',
      exam_date: '2026-11-06',
      semester: '2026-2',
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows backend 400 detail inline on onSubmit rejection, keeps dialog open and never calls toast.error', async () => {
    const user = userEvent.setup()
    const detail = '成绩必须在 0-100 之间（本场满分 100）'
    const onSubmit = vi.fn().mockRejectedValue({ response: { status: 400, data: { detail } } })
    const onOpenChange = vi.fn()
    renderDialog({ isEdit: true, editingRow, onSubmit, onOpenChange })
    const dialog = screen.getByRole('dialog')

    await user.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(screen.getByText(detail)).toBeInTheDocument())
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('resets dirty form when closed and reopened', async () => {
    const { rerender } = renderDialog({ defaultClassId: 1 })
    const scoreInput = within(screen.getByRole('dialog')).getByLabelText('成绩')
    fireEvent.change(scoreInput, { target: { value: '45' } })
    expect(scoreInput).toHaveValue('45')

    rerender(
      <ScoreFormDialog
        open={false}
        onOpenChange={vi.fn()}
        isEdit={false}
        editingRow={null}
        students={students}
        subjects={subjects}
        semesters={semesters}
        classes={classes}
        defaultClassId={1}
        onSubmit={vi.fn()}
      />,
    )
    rerender(
      <ScoreFormDialog
        open
        onOpenChange={vi.fn()}
        isEdit={false}
        editingRow={null}
        students={students}
        subjects={subjects}
        semesters={semesters}
        classes={classes}
        defaultClassId={1}
        onSubmit={vi.fn()}
      />,
    )
    expect(within(screen.getByRole('dialog')).getByLabelText('成绩')).toHaveValue('0')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('M-2: queries listScores by class/subject/type and exact examDate when sessionScores misses, allowing 130 under instance 160', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const otherDateRow: ScoreRecord = {
      ...editingRow,
      id: 201,
      exam_type: '模拟考试',
      exam_date: '2026-11-21',
      full_score: 180,
    }
    const targetRow: ScoreRecord = {
      ...editingRow,
      id: 202,
      exam_type: '模拟考试',
      exam_date: '2026-11-20T00:00:00',
      full_score: 160,
    }
    getSpy.mockImplementation((url: string) => {
      if (url === '/subjects/class/1') return Promise.resolve(classSubjects.filter((c) => c.class_id === 1))
      if (url === '/scores') return Promise.resolve({ total: 2, data: [otherDateRow, targetRow] })
      return Promise.resolve([])
    })
    renderDialog({ sessionScores: [], onSubmit })
    const dialog = screen.getByRole('dialog')
    const user = userEvent.setup()
    await user.selectOptions(within(dialog).getByLabelText('学生'), '101')
    await waitFor(() => expect(within(dialog).getByLabelText('科目')).not.toBeDisabled())
    await user.selectOptions(within(dialog).getByLabelText('科目'), '12')
    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '模拟考试' } })
    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-11-20' } })

    await waitFor(() => expect(screen.getByTestId('full-score-hint')).toHaveTextContent('160'))
    const scoreCalls = getSpy.mock.calls.filter((c) => c[0] === '/scores')
    expect(scoreCalls.length).toBeGreaterThan(0)
    const lastParams = (scoreCalls[scoreCalls.length - 1][1] as { params: Record<string, unknown> }).params
    expect(lastParams).toMatchObject({
      class_id: 1,
      subject_id: 12,
      exam_type: '模拟考试',
      page: 1,
      page_size: 1000,
    })
    expect(lastParams).not.toHaveProperty('exam_date')

    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '130' } })
    await user.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ score: 130 })))
    expect(within(dialog).queryByText(/成绩必须在/)).not.toBeInTheDocument()
  })

  it('M-2: ignores listScores rows from other exam dates and falls back to default chain', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const otherDateOnly: ScoreRecord = {
      ...editingRow,
      id: 301,
      exam_type: '模拟考试',
      exam_date: '2026-11-21',
      full_score: 160,
    }
    getSpy.mockImplementation((url: string) => {
      if (url === '/subjects/class/1') return Promise.resolve(classSubjects.filter((c) => c.class_id === 1))
      if (url === '/scores') return Promise.resolve({ total: 1, data: [otherDateOnly] })
      return Promise.resolve([])
    })
    renderDialog({ sessionScores: [], onSubmit })
    const dialog = screen.getByRole('dialog')
    const user = userEvent.setup()
    await user.selectOptions(within(dialog).getByLabelText('学生'), '101')
    await waitFor(() => expect(within(dialog).getByLabelText('科目')).not.toBeDisabled())
    await user.selectOptions(within(dialog).getByLabelText('科目'), '12')
    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '模拟考试' } })
    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-11-20' } })

    // Other date has 160, but target date has no row -> falls back to exam type default 150.
    await waitFor(() =>
      expect(screen.getByTestId('full-score-hint')).toHaveTextContent('本场生效满分：150'),
    )
    await waitFor(() => {
      expect(getSpy.mock.calls.some((c) => c[0] === '/scores')).toBe(true)
    })

    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '155' } })
    await user.click(within(dialog).getByRole('button', { name: '确定' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(within(dialog).getByText('成绩必须在 0-150 之间（本场满分 150）')).toBeInTheDocument()
  })

  it('M-3: keeps already selected subject_id and shows failure message when class subjects request rejects', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('学生'), '101')
    await waitFor(() => expect(within(dialog).getByLabelText('科目')).not.toBeDisabled())
    await user.selectOptions(within(dialog).getByLabelText('科目'), '11')
    expect(within(dialog).getByLabelText('科目')).toHaveValue('11')

    getSpy.mockImplementation((url: string) => {
      if (url === '/subjects/class/2') {
        return Promise.reject({ response: { status: 500, data: { detail: '班级科目接口故障详情' } } })
      }
      if (url === '/subjects/class/1') return Promise.resolve(classSubjects.filter((c) => c.class_id === 1))
      return Promise.resolve([])
    })
    await user.selectOptions(within(dialog).getByLabelText('学生'), '102')
    await screen.findByText('班级科目接口故障详情')
    await waitFor(() => expect(within(dialog).getByLabelText('科目')).not.toBeDisabled())
    expect(within(dialog).getByLabelText('科目')).toHaveValue('11')
    expect(toastMock.error).not.toHaveBeenCalled()
  })
})
