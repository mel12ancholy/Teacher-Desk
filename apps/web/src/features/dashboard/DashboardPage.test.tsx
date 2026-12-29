import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { EChartsOption } from 'echarts'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import { echartsMockInstances, resetEChartsMock } from '../../../../../tests/frontend/echarts-mock'
import DashboardPage from './DashboardPage'

vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock }
})

type AnyRecord = Record<string, unknown>

const semesters = [
  { id: 12, name: '2026秋季', year: 2026, is_active: true },
  { id: 11, name: '2026春季', year: 2026, is_active: false },
]

const classes = [
  { id: 1, name: '高一(1)班', grade: 1 },
  { id: 2, name: '高一(2)班', grade: 1 },
  { id: 3, name: '高一(3)班', grade: 1 },
]

const examA = { key: '月考|2026-10-10', label: '2026-10-10 月考', exam_type: '月考', date: '2026-10-10', student_count: 40 }
const examB = { key: '期中考试|2026-11-20', label: '2026-11-20 期中考试', exam_type: '期中考试', date: '2026-11-20', student_count: 42 }
const examC = { key: '期末考试|2027-01-15', label: '2027-01-15 期末考试', exam_type: '期末考试', date: '2027-01-15', student_count: 38 }

const conductRows = [
  { student_id: 1, student_name: '生五十', term_id: 12, total_score: 50 },
  { student_id: 2, student_name: '生负三', term_id: 12, total_score: -3 },
  { student_id: 3, student_name: '生四十', term_id: 12, total_score: 40 },
  { student_id: 4, student_name: '生负十', term_id: 12, total_score: -10 },
  { student_id: 5, student_name: '生二五', term_id: 12, total_score: 25 },
  { student_id: 6, student_name: '生十五', term_id: 12, total_score: 15 },
  { student_id: 7, student_name: '生零五', term_id: 12, total_score: 5 },
]

const homeworkItems = [
  { id: 1, title: '数学练习册', class_name: '高一(1)班', subject_name: '数学', due_date: '2026-12-20T08:05:00', due_status: 'overdue' },
  { id: 2, title: '语文背诵', class_name: '高一(2)班', subject_name: null, due_date: '2026-12-30T09:00:00', due_status: 'due_soon' },
  { id: 3, title: '英语听力', class_name: '高一(1)班', subject_name: '英语', due_date: '2026-12-31T23:30:00', due_status: 'ongoing' },
  { id: 4, title: '阅读打卡', class_name: '高一(3)班', subject_name: '语文', due_date: null, due_status: 'no_due' },
  { id: 5, title: '未知状态作业', class_name: null, subject_name: null, due_date: 'invalid-date', due_status: 'weird' },
]

function buildExamReport(classId: number, examKey: string) {
  const found = [examA, examB, examC].find((e) => e.key === examKey) ?? examB
  return {
    exam: { key: found.key, label: `${found.label}-班${classId}`, exam_type: found.exam_type, date: found.date },
    prev_exam: { key: examA.key, label: examA.label },
    summary: {
      student_count: 40,
      avg: 81.5,
      median: 82,
      max: 98,
      min: 40,
      std_dev: 9,
      excellent_rate: 25,
      pass_rate: 88,
      low_rate: 3,
    },
    subjects: [
      { subject_id: 1, subject_name: '语文', full_score: 120, score_rate: 80, avg: 96, grade_avg: 78, grade_avg_entered: null },
      { subject_id: 2, subject_name: '数学', full_score: 150, score_rate: 92, avg: 138, grade_avg: 85, grade_avg_entered: 140 },
    ],
    rankings: [
      { student_id: 1, rank_change: 3 },
      { student_id: 2, rank_change: -1 },
      { student_id: 3, rank_change: -2 },
      { student_id: 4, rank_change: 1 },
      { student_id: 5, rank_change: null },
    ],
    critical: {
      excellence: [{ student_id: 8 }, { student_id: 9 }],
      pass: [{ student_id: 10 }],
    },
    segments: [],
  }
}

function seedAuth(classId: number | null, role = 'class_teacher') {
  useAuthStore.setState({
    token: 'test-token',
    isLoggedIn: true,
    userInfo: { id: 1, username: 'teacher', role, class_id: classId },
    classId: classId ?? undefined,
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
  })
}

function parseHref(href: string | null): URL {
  expect(href).toBeTruthy()
  return new URL(href!, 'http://localhost')
}

function findBarOption(): AnyRecord | undefined {
  for (let i = echartsMockInstances.length - 1; i >= 0; i--) {
    const inst = echartsMockInstances[i]
    if (inst.dispose.mock.calls.length > 0) continue
    const calls = inst.setOption.mock.calls
    for (let j = calls.length - 1; j >= 0; j--) {
      const opt = calls[j][0] as AnyRecord
      const s = (Array.isArray(opt.series) ? opt.series[0] : opt.series) as AnyRecord | undefined
      if (s && s.type === 'bar') return opt
    }
  }
  return undefined
}

describe('DashboardPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let examsByClass: Record<number, typeof examA[]>
  let statsPayload: AnyRecord

  beforeEach(() => {
    resetEChartsMock()
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    localStorage.clear()

    seedAuth(2)
    examsByClass = { 1: [examA], 2: [examB], 3: [] }
    statsPayload = {
      total_students: 120,
      total_classes: 3,
      total_scores: 480,
      avg_score: 82.5,
      attendance_rate: 97.5,
      recent_scores: [
        { id: 1, student_name: '张三', subject_name: '数学', score: 135, exam_type: '期中考试' },
        { id: 2, student_name: '李四', subject_name: '英语', score: 92, exam_type: '月考' },
      ],
      class_rankings: [],
    }

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string, config?: unknown) => {
      const params = (config as { params?: AnyRecord } | undefined)?.params ?? {}
      if (url === '/semesters') return Promise.resolve(semesters)
      if (url === '/classes') return Promise.resolve(classes)
      if (url === '/dashboard/stats') return Promise.resolve(statsPayload)
      if (url === '/analytics/exams') {
        const cid = Number(params.class_id)
        return Promise.resolve(examsByClass[cid] ?? [])
      }
      if (url === '/analytics/exam-report') {
        return Promise.resolve(buildExamReport(Number(params.class_id), String(params.exam_key)))
      }
      if (url === '/conduct/summary') return Promise.resolve(conductRows)
      if (url === '/homeworks') return Promise.resolve({ total: homeworkItems.length, data: homeworkItems })
      return Promise.resolve([])
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    resetEChartsMock()
    useAuthStore.setState({
      token: '',
      isLoggedIn: false,
      userInfo: null,
      classId: undefined,
      isAdmin: false,
      isClassTeacher: false,
      isTeacher: false,
    })
  })

  it('loads overview, latest exam report, conduct top 6, homework and recent scores with exact params', async () => {
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })

    await screen.findByText('对比 2026-10-10 月考')
    expect(screen.getByRole('heading', { name: '数据仪表盘' })).toBeTruthy()
    expect(screen.getByLabelText('选择学期')).toHaveValue('2026秋季')
    expect(screen.getByLabelText('选择班级')).toHaveValue('2')

    expect(getSpy).toHaveBeenCalledWith('/dashboard/stats', { params: { semester: '2026秋季' } })
    expect(getSpy).toHaveBeenCalledWith('/analytics/exams', {
      params: { class_id: 2, semester: '2026秋季' },
    })
    expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
      params: { class_id: 2, semester: '2026秋季', exam_key: examB.key },
    })
    expect(getSpy).toHaveBeenCalledWith('/conduct/summary', { params: { term_id: 12 } })
    expect(getSpy).toHaveBeenCalledWith('/homeworks', {
      params: { archived: false, page: 1, page_size: 5 },
    })

    for (const label of ['学生总数', '班级数量', '成绩记录', '考勤率']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    expect(screen.getByText('120')).toBeTruthy()
    expect(screen.getByText('97.5%')).toBeTruthy()

    for (const label of ['参考人数', '平均得分率', '及格率', '优秀率', '进步/退步', '临界生']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    expect(screen.getByText('81.5%')).toBeTruthy()
    expect(screen.getByText('88%')).toBeTruthy()
    expect(screen.getByText('25%')).toBeTruthy()
    expect(screen.getByText('2↑ 2↓')).toBeTruthy()

    await waitFor(() => {
      const bar = findBarOption()
      expect(bar).toBeTruthy()
      expect(bar!.xAxis).toMatchObject({ max: 100 })
      expect((bar!.xAxis as AnyRecord).axisLabel).toMatchObject({ formatter: '{value}%' })
      expect((bar!.yAxis as AnyRecord).data).toEqual(['数学', '语文'])
      const series = bar!.series as AnyRecord[]
      expect(series[0].label).toMatchObject({ formatter: '{c}%' })
      expect((series[0].data as AnyRecord[]).map((d) => d.value)).toEqual([92, 80])
    })

    expect(screen.getByText('超行分榜')).toBeTruthy()
    const list = screen.getByTestId('conduct-list')
    const items = Array.from(list.children).map((el) => el.textContent)
    expect(items[0]).toContain('生五十')
    expect(items[1]).toContain('生四十')
    expect(items[5]).toContain('生负三')
    expect(screen.queryByText('生负十')).toBeNull()
    expect(screen.getByTestId('conduct-score-1').textContent).toBe('+50')
    expect(screen.getByTestId('conduct-score-1').className).toContain('text-success')
    expect(screen.getByTestId('conduct-score-2').textContent).toBe('-3')
    expect(screen.getByTestId('conduct-score-2').className).toContain('text-destructive')

    expect(screen.getByText('已截止').className).toContain('text-red-700')
    expect(screen.getByText('即将截止').className).toContain('text-amber-700')
    expect(screen.getByText('进行中').className).toContain('bg-green-50')
    expect(screen.getByText('未设截止')).toBeTruthy()
    expect(screen.getByText('数学练习册').className).toBeTruthy()
    expect(screen.getByText('12/20 08:05')).toBeTruthy()
    expect(screen.getAllByText('无截止').length).toBe(2)
    expect(screen.getByText('高一(1)班·数学')).toBeTruthy()

    expect(screen.getByText('最近成绩记录')).toBeTruthy()
    expect(screen.getByText('张三')).toBeTruthy()
    expect(screen.getByText('135')).toBeTruthy()
    expect(screen.getByText('考试类型')).toBeTruthy()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('falls back to first class when own classId is not in accessible classes', async () => {
    seedAuth(999)
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择班级')).toHaveValue('1')
    expect(getSpy).toHaveBeenCalledWith('/analytics/exams', {
      params: { class_id: 1, semester: '2026秋季' },
    })
  })

  it('auto-switches from initial class without exams to first class with exams without duplicate refetch', async () => {
    seedAuth(1)
    examsByClass = { 1: [], 2: [examB], 3: [examC] }
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })

    await screen.findByText('参考人数')
    await waitFor(() => expect(screen.getByLabelText('选择班级')).toHaveValue('2'))
    expect(screen.getByText('2026-11-20 期中考试-班2')).toBeTruthy()

    const reportCallsForClass2 = getSpy.mock.calls.filter(
      (c) => c[0] === '/analytics/exam-report' && ((c[1] as AnyRecord).params as AnyRecord).class_id === 2,
    )
    expect(reportCallsForClass2).toHaveLength(1)
    const examListCallsForClass2 = getSpy.mock.calls.filter(
      (c) => c[0] === '/analytics/exams' && ((c[1] as AnyRecord).params as AnyRecord).class_id === 2,
    )
    expect(examListCallsForClass2).toHaveLength(1)
  })

  it('manual switch to class without exams shows Empty and does not auto-fallback to other classes', async () => {
    const user = userEvent.setup()
    seedAuth(2)
    examsByClass = { 1: [examA], 2: [examB], 3: [] }
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('参考人数')

    await user.selectOptions(screen.getByLabelText('选择班级'), '3')
    await screen.findByText('该班级本学期暂无成绩')
    expect(screen.getByLabelText('选择班级')).toHaveValue('3')

    const reportCallsForClass1 = getSpy.mock.calls.filter(
      (c) => c[0] === '/analytics/exam-report' && ((c[1] as AnyRecord).params as AnyRecord).class_id === 1,
    )
    expect(reportCallsForClass1).toHaveLength(0)
    expect(findBarOption()).toBeUndefined()
  })

  it('manual switch to another class with exams loads and renders that report', async () => {
    const user = userEvent.setup()
    seedAuth(2)
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('2026-11-20 期中考试-班2')

    await user.selectOptions(screen.getByLabelText('选择班级'), '1')
    await screen.findByText('2026-10-10 月考-班1')
    expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
      params: { class_id: 1, semester: '2026秋季', exam_key: examA.key },
    })
  })

  it('passes semester undefined to stats/exams, empty string to exam-report and fallback term_id to conduct for all semesters', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('参考人数')

    await user.selectOptions(screen.getByLabelText('选择学期'), '')
    expect(screen.getByLabelText('选择学期')).toHaveValue('')

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/dashboard/stats', { params: { semester: undefined } })
      expect(getSpy).toHaveBeenCalledWith('/analytics/exams', {
        params: { class_id: 2, semester: undefined },
      })
      expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
        params: { class_id: 2, semester: '', exam_key: examB.key },
      })
    })
    const conductCalls = getSpy.mock.calls.filter((c) => c[0] === '/conduct/summary')
    expect(conductCalls.length).toBeGreaterThanOrEqual(1)
    expect(((conductCalls[conductCalls.length - 1][1] as AnyRecord).params as AnyRecord).term_id).toBe(12)
  })

  it('renders Empty states on all data cards and mounts zero ECharts when data is empty', async () => {
    getSpy.mockImplementation((url: string) => {
      if (url === '/semesters') return Promise.resolve(semesters)
      if (url === '/classes') return Promise.resolve([])
      if (url === '/dashboard/stats') {
        return Promise.resolve({
          total_students: 0,
          total_classes: 0,
          total_scores: 0,
          avg_score: 0,
          attendance_rate: 0,
          recent_scores: [],
          class_rankings: [],
        })
      }
      if (url === '/conduct/summary') return Promise.resolve([])
      if (url === '/homeworks') return Promise.resolve({ total: 0, data: [] })
      return Promise.resolve([])
    })
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })

    await screen.findByText('暂无超行分数据')
    expect(screen.getByText('请选择班级')).toBeTruthy()
    expect(screen.getByText('暂无进行中的作业')).toBeTruthy()
    expect(screen.getByText('暂无成绩记录')).toBeTruthy()
    expect(echartsMockInstances).toHaveLength(0)
    expect(getSpy.mock.calls.some((c) => c[0] === '/analytics/exams')).toBe(false)
    expect(getSpy.mock.calls.some((c) => c[0] === '/analytics/exam-report')).toBe(false)
  })

  it('renders quick entry links with exact URL query keys and omits empty params', async () => {
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('参考人数')
    expect(screen.getByText('快捷入口')).toBeTruthy()

    const scoresLink = parseHref(screen.getByRole('link', { name: '成绩管理' }).getAttribute('href'))
    expect(scoresLink.pathname).toBe('/scores')
    expect(scoresLink.searchParams.get('class_id')).toBe('2')
    expect(scoresLink.searchParams.get('semester')).toBe('2026秋季')
    expect(scoresLink.searchParams.has('exam_type')).toBe(false)

    const analysisLink = parseHref(screen.getByRole('link', { name: '成绩分析' }).getAttribute('href'))
    expect(analysisLink.pathname).toBe('/analysis')
    expect(analysisLink.searchParams.get('class_id')).toBe('2')
    expect(analysisLink.searchParams.get('semester')).toBe('2026秋季')
    expect(analysisLink.searchParams.get('exam_type')).toBe('期中考试')
    expect(analysisLink.searchParams.get('exam_date')).toBe('2026-11-20')

    const fullReportLink = parseHref(screen.getByRole('link', { name: '查看完整报告' }).getAttribute('href'))
    expect(fullReportLink.pathname).toBe('/analysis')
    expect(fullReportLink.searchParams.get('exam_key')).toBe(null)
    expect(fullReportLink.searchParams.get('exam_type')).toBe('期中考试')

    const homeworkLink = parseHref(screen.getByRole('link', { name: '作业管理' }).getAttribute('href'))
    expect(homeworkLink.pathname).toBe('/homework')
    expect(homeworkLink.search).toBe('')

    const conductLink = parseHref(screen.getByRole('link', { name: '操行分明细' }).getAttribute('href'))
    expect(conductLink.pathname).toBe('/conduct-details')
    expect(conductLink.searchParams.get('term_id')).toBe('12')
    expect(conductLink.searchParams.get('class_id')).toBe('2')
    expect(conductLink.searchParams.has('semester')).toBe(false)
  })

  it('renders stats 400 detail inline with zeros overview and never double-toasts or shows raw messages', async () => {
    getSpy.mockImplementation((url: string, config?: unknown) => {
      const params = (config as { params?: AnyRecord } | undefined)?.params ?? {}
      if (url === '/semesters') return Promise.resolve(semesters)
      if (url === '/classes') return Promise.resolve(classes)
      if (url === '/dashboard/stats') {
        return Promise.reject({
          response: { status: 400, data: { detail: '统计接口暂不可用' } },
          message: 'Request failed with status code 400',
        })
      }
      if (url === '/analytics/exams') return Promise.resolve(examsByClass[Number(params.class_id)] ?? [])
      if (url === '/analytics/exam-report') {
        return Promise.resolve(buildExamReport(Number(params.class_id), String(params.exam_key)))
      }
      if (url === '/conduct/summary') return Promise.resolve(conductRows)
      if (url === '/homeworks') return Promise.resolve({ total: 0, data: [] })
      return Promise.resolve([])
    })
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    const alert = await screen.findByRole('alert')
    await waitFor(() => expect(alert).toHaveTextContent('统计接口暂不可用'))
    expect(screen.getByText('学生总数')).toBeTruthy()
    expect(screen.queryByText('Request failed with status code 400')).toBeNull()
    expect(screen.queryByText('Network Error')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('renders localized stats failure fallback on network error without showing Network Error', async () => {
    getSpy.mockImplementation((url: string, config?: unknown) => {
      const params = (config as { params?: AnyRecord } | undefined)?.params ?? {}
      if (url === '/semesters') return Promise.resolve(semesters)
      if (url === '/classes') return Promise.resolve(classes)
      if (url === '/dashboard/stats') return Promise.reject({ message: 'Network Error' })
      if (url === '/analytics/exams') return Promise.resolve(examsByClass[Number(params.class_id)] ?? [])
      if (url === '/analytics/exam-report') {
        return Promise.resolve(buildExamReport(Number(params.class_id), String(params.exam_key)))
      }
      if (url === '/conduct/summary') return Promise.resolve(conductRows)
      if (url === '/homeworks') return Promise.resolve({ total: 0, data: [] })
      return Promise.resolve([])
    })
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('加载统计数据失败')
    expect(screen.queryByText('Network Error')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('keeps all controls and links visible for non-admin teacher role without role-hidden buttons', async () => {
    seedAuth(null, 'teacher')
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择学期')).toBeTruthy()
    expect(screen.getByLabelText('选择班级')).toBeTruthy()
    expect(screen.getByRole('link', { name: '成绩管理' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '成绩分析' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '作业管理' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '操行分明细' })).toBeTruthy()
  })

  it('shows noActiveHomework empty state without inline alert or toast for non-admin without class_id when /homeworks is empty', async () => {
    seedAuth(null, 'teacher')
    getSpy.mockImplementation((url: string) => {
      if (url === '/semesters') return Promise.resolve(semesters)
      if (url === '/classes') return Promise.resolve([])
      if (url === '/dashboard/stats') {
        return Promise.resolve({
          total_students: 0,
          total_classes: 0,
          total_scores: 0,
          avg_score: 0,
          attendance_rate: 0,
          recent_scores: [],
          class_rankings: [],
        })
      }
      if (url === '/conduct/summary') return Promise.resolve([])
      if (url === '/homeworks') return Promise.resolve({ total: 0, data: [] })
      return Promise.reject({
        response: { status: 404, data: { detail: 'Not Found' } },
        message: 'Request failed with status code 404',
      })
    })
    renderWithProviders(<DashboardPage />, { route: '/dashboard' })

    await screen.findByText('暂无进行中的作业')
    expect(getSpy).toHaveBeenCalledWith('/homeworks', {
      params: { archived: false, page: 1, page_size: 5 },
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('Not Found')).toBeNull()
    expect(screen.queryByText('加载最近作业失败')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('disposes active EChart instances on unmount', async () => {
    const view = renderWithProviders(<DashboardPage />, { route: '/dashboard' })
    await screen.findByText('参考人数')
    await waitFor(() => expect(echartsMockInstances.length).toBeGreaterThanOrEqual(1))
    const active = echartsMockInstances.filter((i) => i.dispose.mock.calls.length === 0)
    expect(active.length).toBeGreaterThanOrEqual(1)
    view.unmount()
    for (const inst of active) {
      expect(inst.dispose).toHaveBeenCalled()
    }
  })
})
