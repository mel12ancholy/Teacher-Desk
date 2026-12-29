import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { EChartsOption } from 'echarts'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import { echartsMockInstances, resetEChartsMock } from '../../../../../../tests/frontend/echarts-mock'
import StudentAnalysis from './StudentAnalysis'
import type { StudentAnalysisData, StudentItem } from '../types'

vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock }
})

type AnyRecord = Record<string, unknown>

const sampleStudents: StudentItem[] = [
  { id: 11, name: '张三', class_id: 1, student_no: '001' },
  { id: 12, name: '李四', class_id: 1, student_no: '002' },
  { id: 13, name: '王五', class_id: 1, student_no: '003' },
]

const sampleSubjects = [
  { id: 101, name: '语文', full_score: 120 },
  { id: 102, name: '数学', full_score: 150 },
  { id: 103, name: '英语', full_score: 100 },
]

function createAnalysis(overrides: Partial<StudentAnalysisData> = {}): StudentAnalysisData {
  return {
    student: { id: 11, name: '张三', class_name: '高一(1)班' },
    summary: { total_exams: 3, max_score: 138, max_score_subject: '数学', min_score: 72, min_score_subject: '英语' },
    exams: [
      { key: 'k1', label: '2026-03-01 月考', exam_type: '月考', date: '2026-03-01' },
      { key: 'k2', label: '2026-04-01 期中', exam_type: '期中考试', date: '2026-04-01' },
      { key: 'k3', label: '2026-05-01 月考', exam_type: '月考', date: '2026-05-01' },
    ],
    rank_trend: [
      { key: 'k1', label: '2026-03-01 月考', total_score: 250, rank: 8, class_student_count: 40 },
      { key: 'k2', label: '2026-04-01 期中', total_score: 270, rank: 3, class_student_count: 40 },
      { key: 'k3', label: '2026-05-01 月考', total_score: 260, rank: 5, class_student_count: 40 },
    ],
    exam_details: [
      { key: 'k1', label: '2026-03-01 月考', subject_scores: { 数学: 80, 英语: 70 }, total_score: 150 },
      { key: 'k2', label: '2026-04-01 期中', subject_scores: { 数学: 138, 英语: 72 }, total_score: 210 },
      { key: 'k3', label: '2026-05-01 月考', subject_scores: { 数学: 130, 英语: 85 }, total_score: 215 },
    ],
    subject_analysis: [
      { subject_id: 102, subject_name: '数学', full_score: 150, avg_score: 116, score_rate: 77.3, max_score: 138 },
      { subject_id: 103, subject_name: '英语', full_score: 100, avg_score: 79, score_rate: 79, max_score: 85 },
    ],
    weak_subjects: [
      { subject_id: 103, subject_name: '英语', avg_score: 79, score_rate: 79, gap: 18.5 },
    ],
    ...overrides,
  }
}

const defaultTrendData = {
  exams: [
    { key: 'e1', label: 'E1' },
    { key: 'e2', label: 'E2' },
  ],
  students: [
    { student_id: 11, student_name: '张三', scores: [88, null] },
    { student_id: 12, student_name: '李四', scores: [76, 91] },
  ],
}

function findActiveOptionBySeriesType(type: string): EChartsOption | undefined {
  for (let i = echartsMockInstances.length - 1; i >= 0; i--) {
    const inst = echartsMockInstances[i]
    if (inst.dispose.mock.calls.length > 0) continue
    const calls = inst.setOption.mock.calls
    for (let j = calls.length - 1; j >= 0; j--) {
      const opt = calls[j][0] as AnyRecord
      const series = Array.isArray(opt.series) ? (opt.series as AnyRecord[]) : []
      if (type === 'multi-line' && series.length > 1 && series.every((s) => s.type === 'line')) {
        return opt as EChartsOption
      }
      const first = series[0]
      if (first && first.type === type) return opt as EChartsOption
    }
  }
  return undefined
}

function findCompareOption(): EChartsOption | undefined {
  return findActiveOptionBySeriesType('multi-line')
}

describe('StudentAnalysis', () => {
  let getSpy: MockInstance<typeof apiClient.get>

  function setupMocks(analysis: StudentAnalysisData = createAnalysis(), trendData: unknown = defaultTrendData) {
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string) => {
      if (url === '/subjects') return Promise.resolve(sampleSubjects)
      if (url.startsWith('/analytics/student/')) return Promise.resolve(analysis)
      if (url === '/analytics/subject-trend') return Promise.resolve(trendData)
      return Promise.resolve([])
    })
  }

  beforeEach(() => {
    resetEChartsMock()
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    setupMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    resetEChartsMock()
  })

  it('shows empty state initially without fetching student analysis, and preselects valid defaultSubjectId', async () => {
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} defaultSubjectId={103} />,
    )
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('103'))
    expect(screen.getByText('请选择学生后查看个人成绩分析')).toBeTruthy()
    expect(screen.getByText('请选择科目和学生后查看多人单科成绩对比')).toBeTruthy()
    expect(getSpy.mock.calls.some((c) => String(c[0]).startsWith('/analytics/student/'))).toBe(false)
    expect(getSpy.mock.calls.some((c) => c[0] === '/analytics/subject-trend')).toBe(false)
    expect(echartsMockInstances).toHaveLength(0)
  })

  it('falls back to first subject when defaultSubjectId is not in subjects list', async () => {
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} defaultSubjectId={999} />,
    )
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('101'))
  })

  it('loads student analysis on selection and renders banner, summaries, tables, weak subjects and charts', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} defaultSubjectId={102} />,
    )

    await user.selectOptions(screen.getByLabelText('选择学生'), '11')
    await screen.findByText('张三 - 高一(1)班 - 2026春季')

    expect(getSpy).toHaveBeenCalledWith('/analytics/student/11', { params: { semester: '2026春季' } })
    expect(screen.getByText('历史最低（英语）')).toBeTruthy()
    expect(screen.getByText('最高成绩（数学）')).toBeTruthy()
    expect(screen.getByText('考试次数')).toBeTruthy()
    expect(screen.getAllByText('138').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('116')).toBeTruthy()
    expect(screen.getByText('77.3%')).toBeTruthy()

    expect(screen.getByText('重点关注')).toBeTruthy()
    expect(screen.getByText('79分 / 得分率 79%')).toBeTruthy()
    expect(screen.getByText('低于个人平均 18.5 个百分点')).toBeTruthy()

    await waitFor(() => {
      const bar = findActiveOptionBySeriesType('bar') as AnyRecord | undefined
      expect(bar).toBeTruthy()
      expect((bar!.xAxis as AnyRecord).data).toEqual(['数学', '英语'])
      const series = bar!.series as AnyRecord[]
      expect((series[0].data as AnyRecord[]).map((d) => d.value)).toEqual([130, 85])
    })

    await waitFor(() => {
      const line = findActiveOptionBySeriesType('line') as AnyRecord | undefined
      expect(line).toBeTruthy()
      expect((line!.yAxis as AnyRecord).inverse).toBe(true)
      expect((line!.xAxis as AnyRecord).data).toEqual([
        '2026-03-01 月考',
        '2026-04-01 期中',
        '2026-05-01 月考',
      ])
    })

    fireEvent.change(screen.getByLabelText('选择科目分析考试'), { target: { value: 'k2' } })
    await waitFor(() => {
      const bar = findActiveOptionBySeriesType('bar') as AnyRecord | undefined
      const series = bar!.series as AnyRecord[]
      expect((series[0].data as AnyRecord[]).map((d) => d.value)).toEqual([138, 72])
    })
  })

  it('renders weak-subject empty message when none returned', async () => {
    setupMocks(createAnalysis({ weak_subjects: [] }))
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} />,
    )
    fireEvent.change(screen.getByLabelText('选择学生'), { target: { value: '11' } })
    await screen.findByText('暂无薄弱科目，各科发展均衡')
  })

  it('filters rank trend exam multi-select purely on frontend without extra HTTP and shows Empty when all cleared', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} />,
    )
    fireEvent.change(screen.getByLabelText('选择学生'), { target: { value: '11' } })
    await screen.findByText('张三 - 高一(1)班 - 2026春季')
    await waitFor(() => expect(findActiveOptionBySeriesType('line')).toBeTruthy())

    const httpCallsBefore = getSpy.mock.calls.length
    await user.click(screen.getByRole('button', { name: '筛选趋势考试' }))
    const group = await screen.findByRole('group')

    const cb1 = within(group).getByRole('checkbox', { name: '2026-03-01 月考' })
    const cb2 = within(group).getByRole('checkbox', { name: '2026-04-01 期中' })
    expect(cb1).toBeChecked()
    expect(cb2).toBeChecked()

    await user.click(cb1)
    await waitFor(() => {
      const line = findActiveOptionBySeriesType('line') as AnyRecord
      expect((line.xAxis as AnyRecord).data).toEqual(['2026-04-01 期中', '2026-05-01 月考'])
      expect(line.series && (line.series as AnyRecord[])[0].data).toEqual([3, 5])
    })
    expect(screen.getByText('已选 2 项')).toBeTruthy()

    await user.click(within(group).getByRole('button', { name: '清空' }))
    await screen.findByText('暂无考试数据')
    expect(findActiveOptionBySeriesType('line')).toBeUndefined()

    await user.click(within(group).getByRole('button', { name: '全选' }))
    await waitFor(() => expect(findActiveOptionBySeriesType('line')).toBeTruthy())
    expect(within(group).getByRole('checkbox', { name: '2026-03-01 月考' })).toBeChecked()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('group')).toBeNull())
    expect(getSpy.mock.calls.length).toBe(httpCallsBefore)
  })

  it('fetches multi-student subject trend with comma-joined ids, renders connectNulls=false lines and stops on clear', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} defaultSubjectId={102} />,
    )
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('102'))

    await user.click(screen.getByRole('button', { name: '选择对比学生' }))
    const group = await screen.findByRole('group')

    await user.click(within(group).getByRole('checkbox', { name: '张三' }))
    await user.click(within(group).getByRole('checkbox', { name: '李四' }))

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/analytics/subject-trend', {
        params: {
          class_id: 1,
          semesters: '2026春季',
          subject_id: 102,
          student_ids: '11,12',
        },
      })
    })

    await waitFor(() => {
      const opt = findCompareOption() as AnyRecord | undefined
      expect(opt).toBeTruthy()
      const series = opt!.series as AnyRecord[]
      expect(series).toHaveLength(2)
      expect(series[0].connectNulls).toBe(false)
      expect(series[1].connectNulls).toBe(false)
      expect(series[0].data).toEqual([88, null])
      expect((opt!.xAxis as AnyRecord).data).toEqual(['E1', 'E2'])
      expect((opt!.legend as AnyRecord).data).toEqual(['张三', '李四'])
    })

    await user.click(within(group).getByRole('checkbox', { name: '张三' }))
    await user.click(within(group).getByRole('checkbox', { name: '李四' }))

    await screen.findByText('请选择科目和学生后查看多人单科成绩对比')
    const trendParamsList = getSpy.mock.calls
      .filter((c) => c[0] === '/analytics/subject-trend')
      .map((c) => ((c[1] as AnyRecord).params as AnyRecord))
    expect(trendParamsList.every((p) => typeof p.student_ids === 'string' && p.student_ids.length > 0)).toBe(true)
    expect(trendParamsList[trendParamsList.length - 1].student_ids).toBe('12')
    expect(findCompareOption()).toBeUndefined()
  })

  it('clears compareStudentIds on class change without stale student_ids trend requests and restores placeholder', async () => {
    const user = userEvent.setup()
    const classBStudents: StudentItem[] = [
      { id: 21, name: '赵新', class_id: 2, student_no: '201' },
      { id: 22, name: '钱新', class_id: 2, student_no: '202' },
    ]
    const view = renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} defaultSubjectId={102} />,
    )
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('102'))

    await user.click(screen.getByRole('button', { name: '选择对比学生' }))
    const group = await screen.findByRole('group')
    await user.click(within(group).getByRole('checkbox', { name: '张三' }))
    await user.click(within(group).getByRole('checkbox', { name: '李四' }))

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/analytics/subject-trend', {
        params: {
          class_id: 1,
          semesters: '2026春季',
          subject_id: 102,
          student_ids: '11,12',
        },
      })
    })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '选择对比学生' })).toHaveTextContent('已选 2 项'),
    )
    const trendCallsBeforeSwitch = getSpy.mock.calls.filter(
      (c) => c[0] === '/analytics/subject-trend',
    ).length

    view.rerender(
      <StudentAnalysis students={classBStudents} semester="2026春季" classId={2} defaultSubjectId={102} />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '选择对比学生' })).toHaveTextContent(
        '选择学生（可多选）',
      )
    })
    expect(screen.getByRole('button', { name: '选择对比学生' })).not.toHaveTextContent('已选')
    expect(screen.getByLabelText('选择对比科目')).toHaveValue('102')
    await screen.findByText('请选择科目和学生后查看多人单科成绩对比')

    const trendCallsAfterSwitch = getSpy.mock.calls
      .filter((c) => c[0] === '/analytics/subject-trend')
      .slice(trendCallsBeforeSwitch)
    expect(trendCallsAfterSwitch).toEqual([])
    const allTrendParams = getSpy.mock.calls
      .filter((c) => c[0] === '/analytics/subject-trend')
      .map((c) => ((c[1] as AnyRecord).params as AnyRecord))
    expect(allTrendParams.every((p) => p.class_id !== 2)).toBe(true)
  })

  it('shows localized empty result tip when backend returns zero students for compare query', async () => {
    const user = userEvent.setup()
    setupMocks(createAnalysis(), { exams: [{ key: 'e1', label: 'E1' }], students: [] })
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} defaultSubjectId={102} />,
    )
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('102'))
    await user.click(screen.getByRole('button', { name: '选择对比学生' }))
    const group = await screen.findByRole('group')
    await user.click(within(group).getByRole('checkbox', { name: '张三' }))

    await screen.findByText('所选学生在当前条件下暂无该科成绩')
    expect(findCompareOption()).toBeUndefined()
  })

  it('renders 400 detail inline for student analysis failure without double toast or raw error message', async () => {
    getSpy.mockImplementation((url: string) => {
      if (url === '/subjects') return Promise.resolve(sampleSubjects)
      if (url.startsWith('/analytics/student/')) {
        return Promise.reject({
          response: { status: 400, data: { detail: '该学生无本学期成绩权限' } },
          message: 'Request failed with status code 400',
        })
      }
      return Promise.resolve([])
    })
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} />,
    )
    fireEvent.change(screen.getByLabelText('选择学生'), { target: { value: '11' } })
    await screen.findByText('该学生无本学期成绩权限')
    expect(screen.queryByText('Request failed with status code 400')).toBeNull()
    expect(screen.queryByText('考试次数')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('handles 200 payload with error field and network failure without showing Network Error', async () => {
    setupMocks({ error: '学生不存在' } as unknown as StudentAnalysisData)
    const first = renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} />,
    )
    fireEvent.change(screen.getByLabelText('选择学生'), { target: { value: '11' } })
    await screen.findByText('学生不存在')
    expect(screen.queryByText('考试次数')).toBeNull()
    first.unmount()

    getSpy.mockImplementation((url: string) => {
      if (url === '/subjects') return Promise.resolve(sampleSubjects)
      if (url.startsWith('/analytics/student/')) return Promise.reject({ message: 'Network Error' })
      return Promise.resolve([])
    })
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} />,
    )
    fireEvent.change(screen.getByLabelText('选择学生'), { target: { value: '11' } })
    await screen.findByText('加载个人成绩分析失败')
    expect(screen.queryByText('Network Error')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('renders compare trend error detail inline without double toast', async () => {
    const user = userEvent.setup()
    getSpy.mockImplementation((url: string) => {
      if (url === '/subjects') return Promise.resolve(sampleSubjects)
      if (url === '/analytics/subject-trend') {
        return Promise.reject({ response: { data: { detail: '学期参数不合法' } }, message: 'Network Error' })
      }
      return Promise.resolve([])
    })
    renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} defaultSubjectId={102} />,
    )
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('102'))
    await user.click(screen.getByRole('button', { name: '选择对比学生' }))
    const group = await screen.findByRole('group')
    await user.click(within(group).getByRole('checkbox', { name: '张三' }))

    await screen.findByText('学期参数不合法')
    expect(screen.queryByText('Network Error')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('refetches selected student analysis when semester changes and disposes mounted charts on unmount', async () => {
    const view = renderWithProviders(
      <StudentAnalysis students={sampleStudents} semester="2026春季" classId={1} />,
    )
    fireEvent.change(screen.getByLabelText('选择学生'), { target: { value: '11' } })
    await screen.findByText('张三 - 高一(1)班 - 2026春季')
    await waitFor(() => expect(findActiveOptionBySeriesType('bar')).toBeTruthy())
    const activeInstances = echartsMockInstances.filter((i) => i.dispose.mock.calls.length === 0)

    view.rerender(
      <StudentAnalysis students={sampleStudents} semester="2026秋季" classId={1} />,
    )
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/analytics/student/11', { params: { semester: '2026秋季' } })
    })
    await screen.findByText('张三 - 高一(1)班 - 2026秋季')

    view.unmount()
    for (const inst of activeInstances) {
      expect(inst.dispose).toHaveBeenCalled()
    }
  })
})
