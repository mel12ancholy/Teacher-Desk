import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import ScoresPage from './ScoresPage'
import type { ScoreRecord } from './types'

const { toastMock, confirmDialogMock, downloadExcelMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  confirmDialogMock: vi.fn(),
  downloadExcelMock: vi.fn(),
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock, confirmDialog: confirmDialogMock }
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
const semesters = [
  { id: 1, name: '2026-1', year: 2026 },
  { id: 2, name: '2026-2', year: 2026 },
]
const studentsData = [
  { id: 101, name: '张三', student_no: '001', class_id: 1, class_name: '高一(1)班' },
  { id: 102, name: '李四', student_no: '002', class_id: 2, class_name: '高一(2)班' },
]
const classSubjectsByClass: Record<number, Array<Record<string, unknown>>> = {
  1: [
    { id: 1, class_id: 1, subject_id: 11, subject_name: '语文', is_teaching: true, is_score_related: true },
    { id: 2, class_id: 1, subject_id: 12, subject_name: '数学', is_teaching: true, is_score_related: true },
    { id: 3, class_id: 1, subject_id: 13, subject_name: '体育', is_teaching: true, is_score_related: false },
  ],
  2: [
    { id: 4, class_id: 2, subject_id: 11, subject_name: '语文', is_teaching: true, is_score_related: true },
  ],
}

const defaultScoreRows: ScoreRecord[] = [
  {
    id: 1,
    student_id: 101,
    subject_id: 11,
    class_id: 1,
    score: 95,
    exam_type: '期中考试',
    exam_date: '2026-10-10',
    semester: '2026-1',
    created_at: '2026-10-10T08:00:00',
    student_name: '张三',
    subject_name: '语文',
    full_score: 100,
  },
  {
    id: 2,
    student_id: 102,
    subject_id: 12,
    class_id: 2,
    score: 110,
    exam_type: '期末考试',
    exam_date: '2026-12-20',
    semester: '2026-2',
    created_at: '2026-12-20T08:00:00',
    student_name: '李四',
    subject_name: '数学',
    full_score: 120,
  },
  {
    id: 3,
    student_id: 101,
    subject_id: 12,
    class_id: 1,
    score: 60,
    exam_type: '月考',
    exam_date: '2026-11-15',
    semester: '2026-1',
    created_at: '2026-11-15T08:00:00',
    student_name: '张三',
    subject_name: '数学',
    full_score: 120,
  },
]

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>
}

function renderPage(route?: string) {
  return renderWithProviders(
    <>
      <ScoresPage />
      <LocationProbe />
    </>,
    route ? { route } : undefined,
  )
}

describe('ScoresPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>
  let scoreRows: ScoreRecord[]
  let scoresTotalOverride: number | null
  let scoresImpl: ((params?: Record<string, unknown>) => Promise<{ total: number; data: ScoreRecord[] }>) | null
  let gradeAveragesValue: Array<{ id?: number; subject_id: number; avg_score: number }>

  beforeEach(() => {
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()
    confirmDialogMock.mockReset()
    downloadExcelMock.mockReset()
    scoreRows = defaultScoreRows.map((r) => ({ ...r }))
    scoresTotalOverride = null
    scoresImpl = null
    gradeAveragesValue = []

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/classes') return classes
      if (url === '/subjects') return subjects
      if (url === '/semesters') return semesters
      if (url === '/students') return { total: studentsData.length, data: studentsData }
      if (url === '/subjects/exam-type-full-scores') return []
      if (url.startsWith('/subjects/class/')) {
        const cid = Number(url.split('/').pop())
        return classSubjectsByClass[cid] ?? []
      }
      if (url === '/scores/exam-dates') return ['2026-12-20', '2026-10-10']
      if (url === '/scores/grade-averages') return gradeAveragesValue
      if (url === '/scores/batch-count') return { count: 3 }
      if (url === '/scores') {
        const params = config?.params ?? {}
        if (scoresImpl) return scoresImpl(params)
        const filtered = scoreRows.filter((r) => {
          if (params.class_id !== undefined && r.class_id !== params.class_id) return false
          if (params.subject_id !== undefined && r.subject_id !== params.subject_id) return false
          if (params.student_id !== undefined && r.student_id !== params.student_id) return false
          if (params.semester !== undefined && r.semester !== params.semester) return false
          if (params.exam_type !== undefined && r.exam_type !== params.exam_type) return false
          return true
        })
        return { total: scoresTotalOverride ?? filtered.length, data: filtered }
      }
      return []
    })
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 99 })
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 2 })
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: '成绩删除成功' })
  })

  afterEach(() => {
    useAuthStore.getState().setUserInfo(null)
    vi.restoreAllMocks()
  })

  function scoreCalls() {
    return getSpy.mock.calls.filter((call) => call[0] === '/scores')
  }

  function lastScoreParams(): Record<string, unknown> {
    const calls = scoreCalls()
    return (calls[calls.length - 1]?.[1] as { params: Record<string, unknown> } | undefined)?.params ?? {}
  }

  it('loads dictionaries and first page with exact GET /scores params and renders effective full score badges', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')

    expect(getSpy).toHaveBeenCalledWith('/classes')
    expect(getSpy).toHaveBeenCalledWith('/subjects')
    expect(getSpy).toHaveBeenCalledWith('/semesters')
    expect(getSpy).toHaveBeenCalledWith('/subjects/exam-type-full-scores')
    expect(getSpy).toHaveBeenCalledWith('/students', { params: { page: 1, page_size: 1000 } })
    expect(lastScoreParams()).toEqual({
      class_id: undefined,
      subject_id: undefined,
      student_id: undefined,
      semester: undefined,
      exam_type: undefined,
      page: 1,
      page_size: 20,
    })
    expect(screen.getByTestId('score-value-1')).toHaveTextContent('95')
    expect(screen.getByTestId('score-value-1')).not.toHaveTextContent('/')
    expect(screen.getByTestId('score-value-2')).toHaveTextContent('110/120')
    expect(screen.getByTestId('score-statistics')).toBeInTheDocument()
  })

  it('shows loading indicator during fetch and empty state with no stats when result is empty', async () => {
    let resolveFirst!: (value: { total: number; data: ScoreRecord[] }) => void
    let firstCall = true
    scoresImpl = () => {
      if (firstCall) {
        firstCall = false
        return new Promise((resolve) => {
          resolveFirst = resolve
        })
      }
      return Promise.resolve({ total: 0, data: [] })
    }
    renderPage()
    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent('加载中')
    expect(screen.queryByTestId('grade-average-card')).not.toBeInTheDocument()

    resolveFirst({ total: 0, data: [] })
    await screen.findByText('暂无成绩记录')
    expect(screen.queryByTestId('score-statistics')).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows list HTTP failure detail inline without double toast.error', async () => {
    scoresImpl = () =>
      Promise.reject({ response: { status: 403, data: { detail: '无权访问该班级列表详情' } } })
    renderPage()
    await screen.findByText('无权访问该班级列表详情')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('hides grade average card when no subject filter is selected even with scores present', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    expect(screen.getByTestId('score-statistics')).toBeInTheDocument()
    expect(screen.queryByTestId('grade-average-card')).not.toBeInTheDocument()
    expect(getSpy).not.toHaveBeenCalledWith('/scores/grade-averages', expect.anything())
  })

  it('shows entered grade average value for selected subject latest exam and opens dialog via quick entry', async () => {
    gradeAveragesValue = [{ id: 1, subject_id: 12, avg_score: 88.5 }]
    renderPage()
    await screen.findByTestId('score-row-1')
    await userEvent.setup().selectOptions(screen.getByLabelText('科目'), '12')

    await waitFor(() => expect(lastScoreParams()).toMatchObject({ subject_id: 12, page: 1 }))
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        params: { semester: '2026-2', exam_type: '期末考试', exam_date: '2026-12-20' },
      }),
    )
    const valueEl = await screen.findByTestId('grade-average-value')
    expect(valueEl).toHaveTextContent('88.5')
    expect(screen.queryByTestId('grade-average-pending')).not.toBeInTheDocument()

    await userEvent.setup().click(screen.getByTestId('grade-average-quick-entry'))
    await screen.findByRole('heading', { name: '年级单科平均分录入' })
  })

  it('shows pending click-to-enter when latest exam has no matching grade average and opens dialog on click', async () => {
    gradeAveragesValue = [{ id: 1, subject_id: 11, avg_score: 70 }] // no entry for subject 12
    renderPage()
    await screen.findByTestId('score-row-1')
    await userEvent.setup().selectOptions(screen.getByLabelText('科目'), '12')

    const pending = await screen.findByTestId('grade-average-pending')
    expect(pending).toHaveTextContent('待录入（点击录入）')
    expect(screen.queryByTestId('grade-average-value')).not.toBeInTheDocument()

    await userEvent.setup().click(pending)
    await screen.findByRole('heading', { name: '年级单科平均分录入' })
  })

  it('shows pending state for subject with no score rows without querying grade-averages', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    getSpy.mockClear()

    await userEvent.setup().selectOptions(screen.getByLabelText('科目'), '13') // 体育 has no rows
    await screen.findByTestId('grade-average-pending')
    expect(lastScoreParams()).toMatchObject({ subject_id: 13, page: 1 })
    expect(screen.getByTestId('grade-average-card')).toBeInTheDocument()
    expect(getSpy).not.toHaveBeenCalledWith('/scores/grade-averages', expect.anything())
  })

  it('class change loads class score-related subjects and clears invalid subject filter with page 1', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const user = userEvent.setup()

    await user.selectOptions(screen.getByLabelText('科目'), '13') // 体育 not score-related in class 1
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ subject_id: 13 }))

    await user.selectOptions(screen.getByLabelText('班级'), '1')
    await waitFor(() => {
      const select = screen.getByLabelText('科目') as HTMLSelectElement
      expect(select).toHaveValue('')
      const values = Array.from(select.options).map((o) => o.value)
      expect(values).toContain('11')
      expect(values).toContain('12')
      expect(values).not.toContain('13')
    })
    await waitFor(() =>
      expect(lastScoreParams()).toEqual({
        class_id: 1,
        subject_id: undefined,
        student_id: undefined,
        semester: undefined,
        exam_type: undefined,
        page: 1,
        page_size: 20,
      }),
    )
    // Never issue an intermediate GET /scores with new class_id and stale invalid subject_id.
    const badCombo = scoreCalls().some((c) => {
      const p = (c[1] as { params: Record<string, unknown> }).params
      return p.class_id === 1 && p.subject_id === 13
    })
    expect(badCombo).toBe(false)
  })

  it('semester/exam_type/student filters re-query with page 1 and exam_date filters page client-side', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const user = userEvent.setup()

    await user.selectOptions(screen.getByLabelText('学期'), '2026-2')
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ semester: '2026-2', page: 1 }))

    fireEvent.change(screen.getByLabelText('考试类型'), { target: { value: '期末考试' } })
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ exam_type: '期末考试', page: 1 }))

    await user.selectOptions(screen.getByLabelText('学生/学号'), '102')
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ student_id: 102, page: 1 }))

    fireEvent.change(screen.getByLabelText('考试日期'), { target: { value: '2026-12-20' } })
    await waitFor(() => expect(lastScoreParams().page).toBe(1))
    expect(lastScoreParams()).not.toHaveProperty('exam_date')
    await screen.findByTestId('score-row-2')
    expect(screen.queryByTestId('score-row-1')).not.toBeInTheDocument()
  })

  it('pagination next and page-size changes pass correct page/page_size and filter resets page', async () => {
    scoresTotalOverride = 45
    renderPage()
    await screen.findByTestId('score-row-1')
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ page: 2, page_size: 20 }))

    await user.selectOptions(screen.getByLabelText('每页条数'), '10')
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ page: 1, page_size: 10 }))

    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ page: 2, page_size: 10 }))
    await user.selectOptions(screen.getByLabelText('学期'), '2026-1')
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ page: 1, page_size: 10, semester: '2026-1' }))
  })

  it('create score posts full payload with class_id from selected student, toasts and reloads', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const beforeCount = scoreCalls().length
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: '录入成绩' }))
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('学生'), '101')
    await waitFor(async () => {
      const values = Array.from(
        (within(dialog).getByLabelText('科目') as HTMLSelectElement).options,
      ).map((o) => o.value)
      expect(values).toContain('11')
    })
    await user.selectOptions(within(dialog).getByLabelText('科目'), '11')
    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '99.5' } })
    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '2026-12-01' } })

    await user.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/scores', {
        student_id: 101,
        subject_id: 11,
        class_id: 1,
        score: 99.5,
        exam_type: '期中考试',
        exam_date: '2026-12-01',
        semester: '2026-1',
      }),
    )
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('创建成功'))
    await waitFor(() => expect(scoreCalls().length).toBeGreaterThan(beforeCount))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('edit score sends incremental diff PUT body (only score when only score changed) then reloads list', async () => {
    renderPage()
    const row = await screen.findByTestId('score-row-2')
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: '编辑' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: '编辑成绩' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('学生')).toBeDisabled()
    expect(within(dialog).getByLabelText('学生')).toHaveValue('102')
    expect(within(dialog).getByLabelText('成绩')).toHaveValue('110')

    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '111.5' } })
    await user.click(within(dialog).getByRole('button', { name: '确定' }))

    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith('/scores/2', { score: 111.5 }),
    )
    expect(putSpy).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('修改成功'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('surfaces form 400 detail inline inside dialog without double toast.error', async () => {
    const detail = '成绩必须在 0-100 之间（后端场次满分详情）'
    putSpy.mockRejectedValueOnce({ response: { status: 400, data: { detail } } })
    renderPage()
    const row = await screen.findByTestId('score-row-1')
    await userEvent.setup().click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '96' } })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: '确定' }))
    await screen.findByText(detail)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('delete score uses confirmDialog (cancel aborts, confirm deletes with toast and reload)', async () => {
    renderPage()
    const row = await screen.findByTestId('score-row-1')
    const user = userEvent.setup()

    confirmDialogMock.mockResolvedValueOnce(false)
    await user.click(within(row).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 20))
    expect(deleteSpy).not.toHaveBeenCalled()

    confirmDialogMock.mockResolvedValueOnce(true)
    await user.click(within(row).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/scores/1'))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('删除成功'))
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('delete HTTP failure displays backend detail inline and never calls toast.error', async () => {
    const detail = '无权删除该成绩（测试详情）'
    confirmDialogMock.mockResolvedValueOnce(true)
    deleteSpy.mockRejectedValueOnce({ response: { status: 403, data: { detail } } })
    renderPage()
    const row = await screen.findByTestId('score-row-1')
    await userEvent.setup().click(within(row).getByRole('button', { name: '删除' }))

    await screen.findByText(detail)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('navigates to /analysis with legacy keys plus exam_date when exam date filter is set', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: '成绩分析' }))
    expect(screen.getByTestId('location-probe').textContent).toBe('/analysis')

    await user.selectOptions(screen.getByLabelText('学期'), '2026-1')
    fireEvent.change(screen.getByLabelText('考试类型'), { target: { value: '月考' } })
    await user.click(screen.getByRole('button', { name: '成绩分析' }))
    let parsed = new URL(screen.getByTestId('location-probe').textContent || '', 'http://localhost')
    expect(parsed.pathname).toBe('/analysis')
    expect([...parsed.searchParams.keys()]).toEqual(['semester', 'exam_type'])

    await user.selectOptions(screen.getByLabelText('班级'), '1')
    await waitFor(async () => {
      const values = Array.from((screen.getByLabelText('科目') as HTMLSelectElement).options).map(
        (o) => o.value,
      )
      expect(values).toContain('11')
    })
    await user.selectOptions(screen.getByLabelText('科目'), '11')
    await user.selectOptions(screen.getByLabelText('学生/学号'), '101')
    fireEvent.change(screen.getByLabelText('考试日期'), { target: { value: '2026-10-10' } })
    await waitFor(() =>
      expect(lastScoreParams()).toMatchObject({ class_id: 1, subject_id: 11, page: 1 }),
    )

    await user.click(screen.getByRole('button', { name: '成绩分析' }))
    const raw = screen.getByTestId('location-probe').textContent || ''
    parsed = new URL(raw, 'http://localhost')
    expect(parsed.pathname).toBe('/analysis')
    expect([...parsed.searchParams.keys()]).toEqual([
      'class_id',
      'semester',
      'exam_type',
      'subject_id',
      'exam_date',
    ])
    expect(parsed.searchParams.get('class_id')).toBe('1')
    expect(parsed.searchParams.get('semester')).toBe('2026-1')
    expect(parsed.searchParams.get('exam_type')).toBe('月考')
    expect(parsed.searchParams.get('subject_id')).toBe('11')
    expect(parsed.searchParams.get('exam_date')).toBe('2026-10-10')
    expect(raw).not.toContain('student_id')
    expect(raw).toContain('exam_date=2026-10-10')
  })

  it('exports scores with page 1 page_size 1000 and filters via downloadExcel, warns on empty data', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const user = userEvent.setup()

    await user.selectOptions(screen.getByLabelText('学期'), '2026-1')
    await waitFor(() => expect(lastScoreParams().semester).toBe('2026-1'))

    await user.click(screen.getByRole('button', { name: '导出成绩' }))
    await waitFor(() => expect(downloadExcelMock).toHaveBeenCalledTimes(1))
    expect(lastScoreParams()).toEqual({
      class_id: undefined,
      subject_id: undefined,
      student_id: undefined,
      semester: '2026-1',
      exam_type: undefined,
      page: 1,
      page_size: 1000,
    })
    const [rowsArg, filenameArg, sheetArg] = downloadExcelMock.mock.calls[0] as [
      unknown[][],
      string,
      string,
    ]
    expect(rowsArg[0]).toEqual(['学生姓名', '科目', '成绩', '考试类型', '考试日期', '学期'])
    expect(rowsArg.length).toBe(3) // header + 2 matching rows
    expect(filenameArg).toMatch(/\.xlsx$/)
    expect(sheetArg).toBe('成绩单')
    expect(toastMock.success).toHaveBeenCalledWith('成功导出 2 条成绩记录')

    // Empty export warns and does not download.
    scoreRows = []
    await user.click(screen.getByRole('button', { name: '导出成绩' }))
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledWith('没有成绩数据可导出'))
    expect(downloadExcelMock).toHaveBeenCalledTimes(1)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('header buttons open batch import, grade average and batch delete dialogs and close cleanly', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: '批量导入' }))
    await screen.findByRole('heading', { name: '批量导入成绩' })
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: '年级均分' }))
    await screen.findByRole('heading', { name: '年级单科平均分录入' })
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: '批量删除' }))
    await screen.findByRole('heading', { name: '批量删除历史成绩' })
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: /确认删除/ }),
    ).toBeDisabled()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('keeps all legacy action buttons visible for admin, class_teacher and teacher roles', async () => {
    for (const role of ['admin', 'class_teacher', 'teacher']) {
      useAuthStore.getState().setUserInfo({ id: 1, username: role, role, class_id: 1 })
      const { unmount } = renderPage()
      await screen.findByTestId('score-row-1')
      for (const name of ['录入成绩', '批量导入', '成绩分析', '年级均分', '导出成绩', '批量删除']) {
        expect(screen.getByRole('button', { name })).toBeEnabled()
      }
      const row = screen.getByTestId('score-row-1')
      expect(within(row).getByRole('button', { name: '编辑' })).toBeEnabled()
      expect(within(row).getByRole('button', { name: '删除' })).toBeEnabled()
      unmount()
    }
  })

  it('I-1: applies valid inbound class_id and semester query before first listScores request', async () => {
    renderPage('/scores?class_id=2&semester=2026-2')
    await screen.findByTestId('score-row-2')

    expect(screen.getByLabelText('班级')).toHaveValue('2')
    expect(screen.getByLabelText('学期')).toHaveValue('2026-2')
    expect(scoreCalls().length).toBe(1)
    expect(lastScoreParams()).toMatchObject({
      class_id: 2,
      semester: '2026-2',
      page: 1,
    })
  })

  it('I-1: ignores inaccessible class_id=999, unknown semester and malformed class_id', async () => {
    const first = renderPage('/scores?class_id=999&semester=2099-unknown')
    await screen.findByTestId('score-row-1')
    expect(screen.getByLabelText('班级')).toHaveValue('')
    expect(screen.getByLabelText('学期')).toHaveValue('')
    expect(scoreCalls().length).toBe(1)
    expect(lastScoreParams()).toMatchObject({ class_id: undefined, semester: undefined })
    first.unmount()
    getSpy.mockClear()

    renderPage('/scores?class_id=abc&semester=2026-2')
    await screen.findByTestId('score-row-2')
    expect(screen.getByLabelText('班级')).toHaveValue('')
    expect(screen.getByLabelText('学期')).toHaveValue('2026-2')
    expect(scoreCalls().length).toBe(1)
    expect(lastScoreParams()).toMatchObject({ class_id: undefined, semester: '2026-2' })
  })

  it('I-4: main exam type filter is Input + datalist allowing custom exam_type and clearing to all', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const input = screen.getByLabelText('考试类型')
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

    fireEvent.change(input, { target: { value: '折算考试' } })
    await waitFor(() =>
      expect(lastScoreParams()).toMatchObject({ exam_type: '折算考试', page: 1 }),
    )
    expect(lastScoreParams()).not.toHaveProperty('exam_date')

    fireEvent.change(input, { target: { value: '' } })
    await waitFor(() => expect(lastScoreParams().exam_type).toBeUndefined())
  })

  it('M-1: editing only semester PUTs only { semester } once and toasts once', async () => {
    renderPage()
    const row = await screen.findByTestId('score-row-1')
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')

    await user.selectOptions(within(dialog).getByLabelText('学期'), '2026-2')
    await user.click(within(dialog).getByRole('button', { name: '确定' }))

    await waitFor(() => expect(putSpy).toHaveBeenCalledTimes(1))
    expect(putSpy).toHaveBeenCalledWith('/scores/1', { semester: '2026-2' })
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('修改成功'))
    expect(toastMock.success).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('M-1: changing exam_type and score runs two ordered PUTs (session fields then score) and one toast after both', async () => {
    let resolveSecond!: (value: unknown) => void
    putSpy
      .mockImplementationOnce(() => Promise.resolve({ id: 1 }))
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveSecond = resolve }),
      )
    renderPage()
    const row = await screen.findByTestId('score-row-1')
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '月考' } })
    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '98' } })
    await user.click(within(dialog).getByRole('button', { name: '确定' }))

    await waitFor(() => expect(putSpy).toHaveBeenCalledTimes(2))
    expect(putSpy.mock.calls[0]).toEqual(['/scores/1', { exam_type: '月考' }])
    expect(putSpy.mock.calls[1]).toEqual(['/scores/1', { score: 98 }])
    // No success toast before second PUT resolves.
    expect(toastMock.success).not.toHaveBeenCalledWith('修改成功')
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await act(async () => {
      resolveSecond({ id: 1, full_score: 100 })
    })
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('修改成功'))
    expect(toastMock.success).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('M-1: second PUT failure surfaces inline detail without first-step success toast and keeps dialog open', async () => {
    const detail = '新场次下分数超出满分详情'
    putSpy
      .mockImplementationOnce(() => Promise.resolve({ id: 1 }))
      .mockImplementationOnce(() =>
        Promise.reject({ response: { status: 400, data: { detail } } }),
      )
    renderPage()
    const row = await screen.findByTestId('score-row-1')
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText('考试类型'), { target: { value: '月考' } })
    fireEvent.change(within(dialog).getByLabelText('成绩'), { target: { value: '98' } })
    await user.click(within(dialog).getByRole('button', { name: '确定' }))

    await screen.findByText(detail)
    expect(putSpy).toHaveBeenCalledTimes(2)
    expect(putSpy.mock.calls[0]).toEqual(['/scores/1', { exam_type: '月考' }])
    expect(putSpy.mock.calls[1]).toEqual(['/scores/1', { score: 98 }])
    expect(toastMock.success).not.toHaveBeenCalledWith('修改成功')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('M-1: clearing an existing non-empty exam_date warns inline and via toast.warning, blocks fake success', async () => {
    renderPage()
    const row = await screen.findByTestId('score-row-1')
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByLabelText('考试日期')).toHaveValue('2026-10-10')
    fireEvent.change(within(dialog).getByLabelText('考试日期'), { target: { value: '' } })
    await user.click(within(dialog).getByRole('button', { name: '确定' }))

    await screen.findByText('后端不支持清空考试日期，请重新选择具体日期后再保存')
    expect(toastMock.warning).toHaveBeenCalledWith(
      '后端不支持清空考试日期，请重新选择具体日期后再保存',
    )
    expect(putSpy).not.toHaveBeenCalled()
    expect(toastMock.success).not.toHaveBeenCalledWith('修改成功')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('M-3: class switch HTTP failure keeps selected subject, aborts switch and shows failure feedback', async () => {
    renderPage()
    await screen.findByTestId('score-row-1')
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('科目'), '12')
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ subject_id: 12 }))

    const baseImpl = getSpy.getMockImplementation()!
    getSpy.mockImplementation((url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/subjects/class/2') {
        return Promise.reject({ response: { status: 500, data: {} } })
      }
      return baseImpl(url, config)
    })
    getSpy.mockClear()

    await user.selectOptions(screen.getByLabelText('班级'), '2')
    await screen.findByText('加载班级科目失败，请稍后重试')

    expect(screen.getByLabelText('科目')).toHaveValue('12')
    expect(screen.getByLabelText('班级')).toHaveValue('')
    expect(scoreCalls()).toHaveLength(0)
    expect(toastMock.warning).toHaveBeenCalledWith('加载班级科目失败，请稍后重试')
    expect(screen.queryByText(/该班级没有「成绩相关」的科目/)).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('I-3: examDate fetches all pages (no server exam_date), slices locally, and Pagination total matches filtered count', async () => {
    const crossRows: ScoreRecord[] = []
    for (let i = 1; i <= 20; i += 1) {
      crossRows.push({
        ...defaultScoreRows[0],
        id: 100 + i,
        subject_id: 12,
        subject_name: '数学',
        full_score: 120,
        score: 90,
        exam_type: '期末考试',
        exam_date: '2026-12-20',
      })
    }
    for (let i = 1; i <= 12; i += 1) {
      crossRows.push({
        ...defaultScoreRows[0],
        id: 200 + i,
        subject_id: 12,
        subject_name: '数学',
        full_score: 120,
        score: 80,
        exam_type: '期末考试',
        exam_date: '2026-10-10',
      })
    }
    // Simulate server paging with fixed 20-row pages regardless of requested page_size.
    scoresImpl = async (params = {}) => {
      const p = Number(params.page ?? 1)
      return { total: crossRows.length, data: crossRows.slice((p - 1) * 20, p * 20) }
    }

    renderPage()
    await screen.findByTestId('score-row-101')
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('科目'), '12')
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ subject_id: 12 }))
    await user.selectOptions(screen.getByLabelText('每页条数'), '10')
    await waitFor(() => expect(lastScoreParams()).toMatchObject({ page_size: 10 }))

    getSpy.mockClear()
    fireEvent.change(screen.getByLabelText('考试日期'), { target: { value: '2026-10-10' } })
    await screen.findByTestId('score-row-201')
    await screen.findByTestId('score-row-210')
    expect(screen.queryByTestId('score-row-211')).not.toBeInTheDocument()
    expect(screen.queryByTestId('score-row-101')).not.toBeInTheDocument()
    expect(screen.getByText('共 12 条')).toBeInTheDocument()
    expect(screen.queryByText('共 32 条')).not.toBeInTheDocument()

    const fetchCalls = scoreCalls().map(
      (c) => (c[1] as { params: Record<string, unknown> }).params,
    )
    expect(fetchCalls.length).toBeGreaterThanOrEqual(2)
    for (const p of fetchCalls) {
      expect(p).not.toHaveProperty('exam_date')
      expect(p.page_size).toBe(1000)
    }
    expect(fetchCalls.map((p) => p.page)).toContain(1)
    expect(fetchCalls.map((p) => p.page)).toContain(2)

    // Next page slices locally without extra HTTP requests.
    const callsBeforeNext = scoreCalls().length
    await user.click(screen.getByRole('button', { name: '下一页' }))
    await screen.findByTestId('score-row-211')
    expect(screen.getByTestId('score-row-212')).toBeInTheDocument()
    expect(screen.queryByTestId('score-row-201')).not.toBeInTheDocument()
    expect(scoreCalls().length).toBe(callsBeforeNext)

    // Date with no matches: Empty and total=0 agree (never stale server total 32).
    fireEvent.change(screen.getByLabelText('考试日期'), { target: { value: '2025-01-01' } })
    await screen.findByText('暂无成绩记录')
    expect(screen.getByText('共 0 条')).toBeInTheDocument()
    expect(screen.queryByText('共 32 条')).not.toBeInTheDocument()
  })

  it('I-3: grade average card uses filtered examDate session and never queries other dates', async () => {
    const crossRows: ScoreRecord[] = []
    for (let i = 1; i <= 20; i += 1) {
      crossRows.push({
        ...defaultScoreRows[0],
        id: 100 + i,
        subject_id: 12,
        full_score: 120,
        exam_type: '期末考试',
        exam_date: '2026-12-20',
      })
    }
    for (let i = 1; i <= 12; i += 1) {
      crossRows.push({
        ...defaultScoreRows[0],
        id: 200 + i,
        subject_id: 12,
        full_score: 120,
        exam_type: '期末考试',
        exam_date: '2026-10-10',
      })
    }
    scoresImpl = async (params = {}) => {
      const p = Number(params.page ?? 1)
      return { total: crossRows.length, data: crossRows.slice((p - 1) * 20, p * 20) }
    }
    gradeAveragesValue = [{ id: 5, subject_id: 12, avg_score: 77 }]

    renderPage()
    await screen.findByTestId('score-row-101')
    await userEvent.setup().selectOptions(screen.getByLabelText('科目'), '12')
    await screen.findByTestId('grade-average-value')
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        params: { semester: '2026-1', exam_type: '期末考试', exam_date: '2026-12-20' },
      }),
    )

    getSpy.mockClear()
    fireEvent.change(screen.getByLabelText('考试日期'), { target: { value: '2026-10-10' } })
    await screen.findByTestId('score-row-201')
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        params: { semester: '2026-1', exam_type: '期末考试', exam_date: '2026-10-10' },
      }),
    )
    const gaDates = getSpy.mock.calls
      .filter((c) => c[0] === '/scores/grade-averages')
      .map((c) => (c[1] as { params: { exam_date: string } }).params.exam_date)
    expect(gaDates.length).toBeGreaterThan(0)
    expect(gaDates.every((d) => d === '2026-10-10')).toBe(true)
    expect(screen.getByTestId('grade-average-value')).toHaveTextContent('77')
  })

  it('I-3: export with examDate fetches all pages, filters by date before downloadExcel and omits exam_date query', async () => {
    const crossRows: ScoreRecord[] = []
    for (let i = 1; i <= 20; i += 1) {
      crossRows.push({
        ...defaultScoreRows[0],
        id: 100 + i,
        subject_id: 12,
        full_score: 120,
        score: 90,
        exam_type: '期末考试',
        exam_date: '2026-12-20',
      })
    }
    for (let i = 1; i <= 12; i += 1) {
      crossRows.push({
        ...defaultScoreRows[0],
        id: 200 + i,
        subject_id: 12,
        full_score: 120,
        score: 80,
        exam_type: '期末考试',
        exam_date: '2026-10-10',
      })
    }
    scoresImpl = async (params = {}) => {
      const p = Number(params.page ?? 1)
      return { total: crossRows.length, data: crossRows.slice((p - 1) * 20, p * 20) }
    }

    renderPage()
    await screen.findByTestId('score-row-101')
    fireEvent.change(screen.getByLabelText('考试日期'), { target: { value: '2026-10-10' } })
    await screen.findByTestId('score-row-201')

    getSpy.mockClear()
    await userEvent.setup().click(screen.getByRole('button', { name: '导出成绩' }))
    await waitFor(() => expect(downloadExcelMock).toHaveBeenCalledTimes(1))

    const exportCalls = scoreCalls().map(
      (c) => (c[1] as { params: Record<string, unknown> }).params,
    )
    expect(exportCalls.length).toBeGreaterThanOrEqual(2)
    for (const p of exportCalls) {
      expect(p).not.toHaveProperty('exam_date')
      expect(p.page_size).toBe(1000)
    }

    const [rowsArg] = downloadExcelMock.mock.calls[0] as [unknown[][], string, string]
    expect(rowsArg).toHaveLength(13) // header + 12 matching rows only
    expect(rowsArg.slice(1).every((r) => r[4] === '2026-10-10')).toBe(true)
    expect(toastMock.success).toHaveBeenCalledWith('成功导出 12 条成绩记录')
  })

  it('falls back one page when deleting the last row on page > 1', async () => {
    let pageTwoDeleted = false
    const lastRow: ScoreRecord = { ...defaultScoreRows[0], id: 999, student_name: '张三' }
    scoresImpl = async (params = {}) => {
      if (Number(params.page) === 2) {
        return { total: pageTwoDeleted ? 20 : 21, data: pageTwoDeleted ? [] : [lastRow] }
      }
      return { total: 21, data: scoreRows }
    }
    deleteSpy.mockImplementationOnce(async () => {
      pageTwoDeleted = true
      return { message: '成绩删除成功' }
    })
    confirmDialogMock.mockResolvedValueOnce(true)

    renderPage()
    await screen.findByTestId('score-row-1')
    await userEvent.setup().click(screen.getByRole('button', { name: '下一页' }))
    await screen.findByTestId('score-row-999')
    expect(lastScoreParams().page).toBe(2)

    await userEvent.setup().click(
      within(screen.getByTestId('score-row-999')).getByRole('button', { name: '删除' }),
    )
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/scores/999'))
    await waitFor(() => expect(lastScoreParams().page).toBe(1))
    await screen.findByTestId('score-row-1')
  })
})
