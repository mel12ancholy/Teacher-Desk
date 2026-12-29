import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { EChartsOption } from 'echarts'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import { echartsMockInstances, resetEChartsMock } from '../../../../../../tests/frontend/echarts-mock'
import ExamReport from './ExamReport'
import type { ExamReportData } from '../types'

vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock }
})

type AnyRecord = Record<string, unknown>

const sampleExams = [
  { key: '月考|2026-10-15', label: '2026-10-15 月考', exam_type: '月考', date: '2026-10-15', student_count: 40 },
  { key: '期中考试|2026-11-20', label: '2026-11-20 期中考试', exam_type: '期中考试', date: '2026-11-20', student_count: 40 },
]

function createReport(overrides: Partial<ExamReportData> = {}): ExamReportData {
  return {
    exam: { key: '期中考试|2026-11-20', label: '2026-11-20 期中考试', exam_type: '期中考试', date: '2026-11-20' },
    prev_exam: { key: '月考|2026-10-15', label: '2026-10-15 月考' },
    summary: {
      student_count: 40,
      avg: 78.5,
      median: 80,
      max: 96,
      min: 42,
      std_dev: 11.2,
      excellent_rate: 22.5,
      pass_rate: 87.5,
      low_rate: 5,
    },
    subjects: [
      {
        subject_id: 1,
        subject_name: '数学',
        full_score: 150,
        avg: 112.5,
        score_rate: 75,
        max: 145,
        min: 40,
        std_dev: 15,
        excellent_rate: 20,
        pass_rate: 85,
        low_rate: 5,
        grade_avg: 80,
        grade_avg_entered: null,
      },
      {
        subject_id: 2,
        subject_name: '英语',
        full_score: 100,
        avg: 88,
        score_rate: 88,
        max: 99,
        min: 60,
        std_dev: 9,
        excellent_rate: 40,
        pass_rate: 100,
        low_rate: 0,
        grade_avg: 80,
        grade_avg_entered: 85,
      },
    ],
    segments: [
      { label: '90-100', count: 10 },
      { label: '80-90', count: 15 },
      { label: '50-60', count: 5 },
    ],
    rankings: [
      { student_id: 101, student_name: '张三', total_score: 600, norm_total: 400, subject_scores: { 数学: 145, 英语: 95 }, rank: 1, prev_rank: 5, rank_change: 4 },
      { student_id: 102, student_name: '李四', total_score: 550, norm_total: 380, subject_scores: { 数学: 135, 英语: 88 }, rank: 2, prev_rank: 2, rank_change: 0 },
      { student_id: 103, student_name: '王五', total_score: 500, norm_total: 350, subject_scores: { 数学: 90, 英语: 80 }, rank: 3, prev_rank: 1, rank_change: -2 },
      { student_id: 104, student_name: '赵六', total_score: 480, norm_total: 330, subject_scores: { 数学: 120, 英语: 70 }, rank: 4, prev_rank: null, rank_change: null },
      { student_id: 105, student_name: '钱七', total_score: 300, norm_total: 200, subject_scores: { 数学: null, 英语: 60 }, rank: 5, prev_rank: 6, rank_change: null },
    ],
    critical: {
      excellence: [{ student_id: 201, student_name: '戊同学', avg_score: 88.2, gap: 1.8 }],
      pass: [],
    },
    ...overrides,
  }
}

function findLatestOptionBySeriesType(type: string): EChartsOption | undefined {
  for (const inst of echartsMockInstances) {
    if (inst.dispose.mock.calls.length > 0) continue
    const calls = inst.setOption.mock.calls
    for (let i = calls.length - 1; i >= 0; i--) {
      const opt = calls[i][0] as AnyRecord
      const s = (Array.isArray(opt.series) ? opt.series[0] : opt.series) as AnyRecord | undefined
      if (s && s.type === type) return opt as EChartsOption
    }
  }
  return undefined
}

function reportCallCount(getSpy: MockInstance<typeof apiClient.get>): number {
  return getSpy.mock.calls.filter((c) => c[0] === '/analytics/exam-report').length
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('ExamReport', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let putSpy: MockInstance<typeof apiClient.put>
  let postSpy: MockInstance<typeof apiClient.post>
  let deleteSpy: MockInstance<typeof apiClient.delete>

  function setupMocks(report: ExamReportData = createReport(), exams = sampleExams) {
    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string) => {
      if (url === '/analytics/exams') return Promise.resolve(exams)
      if (url === '/analytics/exam-report') return Promise.resolve(report)
      if (url === '/subjects') {
        return Promise.resolve([
          { id: 1, name: '数学', full_score: 120 },
          { id: 2, name: '英语', full_score: 100 },
        ])
      }
      if (url === '/subjects/exam-type-full-scores') {
        return Promise.resolve([{ id: 9, subject_id: 1, exam_type: '期中考试', full_score: 130 }])
      }
      if (url === '/scores/grade-averages') {
        return Promise.resolve([
          { id: 500, subject_id: 1, avg_score: 80 },
          { id: 501, subject_id: 2, avg_score: 85 },
        ])
      }
      return Promise.resolve([])
    })
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ message: 'ok', full_score: 120 })
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ saved: 1 })
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok', full_score: 120 })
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

  it('loads exams, picks initial exam by exam_date/defaultExamType and renders metrics, rates and subject table', async () => {
    renderWithProviders(
      <ExamReport classId={1} semester="2026秋季" defaultExamType="月考" defaultExamDate="2026-11-20" />,
    )

    await screen.findByText('参考人数')
    expect(getSpy).toHaveBeenCalledWith('/analytics/exams', {
      params: { class_id: 1, semester: '2026秋季' },
    })
    expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
      params: { class_id: 1, semester: '2026秋季', exam_key: '期中考试|2026-11-20' },
    })
    expect(screen.getByLabelText('选择考试')).toHaveValue('期中考试|2026-11-20')

    for (const label of ['参考人数', '平均得分率', '中位数', '标准差', '最高平均得分率', '最低平均得分率']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    }
    expect(screen.getByText('78.5%')).toBeTruthy()
    expect(screen.getByText('11.2')).toBeTruthy()
    expect(screen.getByText('优秀率（个人平均得分率 ≥90%）')).toBeTruthy()
    expect(screen.getByText('及格率（个人平均得分率 ≥60%）')).toBeTruthy()
    expect(screen.getByText('低分率（个人平均得分率 <40%）')).toBeTruthy()
    expect(screen.getByText('22.5%')).toBeTruthy()
    expect(screen.getByText('87.5%')).toBeTruthy()

    expect(screen.getByText('年级均分(录入)')).toBeTruthy()
    expect(screen.getByText('待录入')).toBeTruthy()
    expect(screen.getByText('112.5')).toBeTruthy()
    expect(screen.getByText('85')).toBeTruthy()
    expect(screen.getByTestId('school-rate-1').className).toContain('text-destructive')
    expect(screen.getByTestId('school-rate-2').className).toContain('text-success')
    expect(screen.getByText('进退步对照：2026-10-15 月考')).toBeTruthy()
  })

  it('preselects latest exam of defaultExamType when no valid exam_date provided', async () => {
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" defaultExamType="月考" />)
    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择考试')).toHaveValue('月考|2026-10-15')
  })

  it('renders segment bar and balance radar ECharts options with radar max from effective full score', async () => {
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')

    await waitFor(() => {
      expect(findLatestOptionBySeriesType('bar')).toBeTruthy()
      expect(findLatestOptionBySeriesType('radar')).toBeTruthy()
    })

    const segOpt = findLatestOptionBySeriesType('bar') as AnyRecord
    expect((segOpt.xAxis as AnyRecord).data).toEqual(['90-100', '80-90', '50-60'])
    expect((segOpt.yAxis as AnyRecord).name).toBe('人数')

    const radarOpt = findLatestOptionBySeriesType('radar') as AnyRecord
    const indicators = (radarOpt.radar as AnyRecord).indicator as Array<{ name: string; max: number }>
    expect(indicators).toEqual([
      { name: '数学', max: 150 },
      { name: '英语', max: 100 },
    ])
  })

  it('renders Empty for empty segments and empty subjects and mounts no chart instances', async () => {
    setupMocks(createReport({ segments: [], subjects: [] }))
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)

    await screen.findByText('暂无分数段数据')
    expect(screen.getByText('暂无科目数据')).toBeTruthy()
    expect(echartsMockInstances).toHaveLength(0)
  })

  it('renders backend critical fields verbatim and empty state for pass critical group', async () => {
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('戊同学 88.2（差 1.8）')
    expect(screen.getByText('◆ 优秀临界生（平均得分率 85-89.9，距优秀线 ≤5）')).toBeTruthy()
    expect(screen.getByText('本场无及格临界生')).toBeTruthy()
    expect(screen.queryByText('本场无优秀临界生')).toBeNull()
  })

  it('renders rank change direction, colors, null dash and filters via onlyChanged switch', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)

    await screen.findByText('↑ 进步 4 名')
    expect(screen.getByTestId('rank-change-101').className).toContain('text-success')
    expect(screen.getByTestId('rank-change-103').textContent).toBe('↓ 退步 2 名')
    expect(screen.getByTestId('rank-change-103').className).toContain('text-destructive')
    expect(screen.getByTestId('rank-change-102').textContent).toBe('持平')
    expect(screen.getByTestId('rank-change-104').textContent).toBe('—')
    expect(screen.getByTestId('rank-change-105').textContent).toBe('—')
    expect(screen.getByText('名次与进退步（按折算总分排名；对比 2026-10-15 月考）')).toBeTruthy()

    await user.click(screen.getByRole('checkbox', { name: '只看有变化的学生' }))
    expect(screen.getByText('张三')).toBeTruthy()
    expect(screen.getByText('王五')).toBeTruthy()
    expect(screen.queryByText('李四')).toBeNull()
    expect(screen.queryByText('赵六')).toBeNull()
    expect(screen.queryByText('钱七')).toBeNull()

    await user.click(screen.getByRole('checkbox', { name: '只看有变化的学生' }))
    expect(screen.getByText('李四')).toBeTruthy()
  })

  it('hides onlyChanged checkbox and shows no-prev-exam title on first exam of semester', async () => {
    setupMocks(createReport({ prev_exam: null }))
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('名次与进退步（按折算总分排名；— 本学期首场考试，无对照 —）')
    expect(screen.queryByRole('checkbox', { name: '只看有变化的学生' })).toBeNull()
  })

  it('opens subject rank dialog sorted desc with top badges, full score suffix and Escape close; also handles empty scores and full=100', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')

    const rankButtons = screen.getAllByRole('button', { name: '单科名次' })
    await user.click(rankButtons[0])

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('数学 单科名次 — 2026-11-20 期中考试')).toBeTruthy()
    let rows = within(dialog).getAllByRole('row')
    expect(rows).toHaveLength(5)
    expect(rows[1]).toHaveTextContent('张三')
    expect(rows[1]).toHaveTextContent('145/150')
    expect(rows[2]).toHaveTextContent('李四')
    expect(rows[2]).toHaveTextContent('135/150')
    expect(rows[3]).toHaveTextContent('赵六')
    expect(rows[3]).toHaveTextContent('120/150')
    expect(rows[4]).toHaveTextContent('王五')
    expect(rows[4]).toHaveTextContent('90/150')
    expect(within(dialog).queryByText('钱七')).toBeNull()

    expect(within(rows[1]).getByText('1').className).toContain('bg-red-50')
    expect(within(rows[2]).getByText('2').className).toContain('bg-amber-50')
    expect(within(rows[3]).getByText('3').className).toContain('bg-green-50')
    expect(within(rows[4]).getByText('4').className).toContain('bg-muted')

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await user.click(screen.getAllByRole('button', { name: '单科名次' })[1])
    const englishDialog = await screen.findByRole('dialog')
    expect(within(englishDialog).getByText('95')).toBeTruthy()
    expect(within(englishDialog).queryByText('/100')).toBeNull()
    rows = within(englishDialog).getAllByRole('row')
    expect(rows).toHaveLength(6)
  })

  it('shows empty subject rank state when all students lack subject scores', async () => {
    const user = userEvent.setup()
    const report = createReport({
      rankings: [
        { student_id: 1, student_name: '甲', total_score: 0, norm_total: 0, subject_scores: { 数学: null }, rank: 1, prev_rank: null, rank_change: null },
      ],
    })
    setupMocks(report)
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')

    await user.click(screen.getAllByRole('button', { name: '单科名次' })[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('该科目本场无成绩')).toBeTruthy()
  })

  it('saves full score via PUT null-body query params, keeps dialog open, toasts localized success and refreshes report', async () => {
    const user = userEvent.setup()
    let currentReport = createReport()
    getSpy.mockImplementation((url: string) => {
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') return Promise.resolve(currentReport)
      if (url === '/subjects') return Promise.resolve([{ id: 1, name: '数学', full_score: 120 }])
      if (url === '/subjects/exam-type-full-scores') {
        return Promise.resolve([{ id: 9, subject_id: 1, exam_type: '期中考试', full_score: 130 }])
      }
      return Promise.resolve([])
    })
    putSpy.mockImplementation(async () => {
      currentReport = createReport({
        subjects: [
          { ...createReport().subjects[0], full_score: 120 },
          createReport().subjects[1],
        ],
      })
      return { message: 'ok', full_score: 120 }
    })

    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    const initialReportCalls = reportCallCount(getSpy)

    await user.click(screen.getByRole('button', { name: '本场满分设置' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('本场各科满分设置')).toBeTruthy()
    expect(within(dialog).getByText('当前生效')).toBeTruthy()
    expect(within(dialog).getByText('默认满分（回落参考）')).toBeTruthy()
    await waitFor(() => expect(within(dialog).getByText('130')).toBeTruthy())

    const input = within(dialog).getByLabelText('数学 新满分')
    expect(input).toHaveValue('150')

    await user.clear(input)
    expect(input).toHaveValue('')
    const mathRow = within(screen.getByRole('dialog')).getByText('数学', { selector: 'td' }).closest('tr')!
    expect(within(mathRow).getByRole('button', { name: '保存' })).toBeDisabled()

    await user.type(input, '120')
    expect(input).toHaveValue('120')
    const saveBtn = within(mathRow).getByRole('button', { name: '保存' })
    expect(saveBtn).not.toBeDisabled()
    await user.click(saveBtn)

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/analytics/exam-full-score', null, {
        params: {
          class_id: 1,
          subject_id: 1,
          exam_type: '期中考试',
          exam_date: '2026-11-20',
          full_score: 120,
        },
      })
    })
    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('数学 本场满分已设为 120')
      expect(screen.getByTestId('current-full-1')).toHaveTextContent('120')
    })
    expect(reportCallCount(getSpy)).toBeGreaterThan(initialReportCalls)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(toastMock.warning).not.toHaveBeenCalled()
  })

  it('restores default full score via DELETE query params and applies backend fallback full_score', async () => {
    const user = userEvent.setup()
    let currentReport = createReport()
    getSpy.mockImplementation((url: string) => {
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') return Promise.resolve(currentReport)
      return Promise.resolve([])
    })
    deleteSpy.mockImplementation(async () => {
      currentReport = createReport({
        subjects: [{ ...createReport().subjects[0], full_score: 120 }, createReport().subjects[1]],
      })
      return { message: 'cleared', full_score: 120 }
    })

    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    await user.click(screen.getByRole('button', { name: '本场满分设置' }))
    await screen.findByRole('dialog')

    const mathRow = within(screen.getByRole('dialog')).getByText('数学', { selector: 'td' }).closest('tr')!
    const restoreBtn = within(mathRow).getByRole('button', { name: '还原默认' })
    expect(restoreBtn).not.toBeDisabled()
    await user.click(restoreBtn)

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('/analytics/exam-full-score', {
        params: {
          class_id: 1,
          subject_id: 1,
          exam_type: '期中考试',
          exam_date: '2026-11-20',
        },
      })
    })
    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('数学 已还原默认（当前生效 120）')
      expect(screen.getByTestId('current-full-1')).toHaveTextContent('120')
    })
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows full score save failure inline with detail then localized fallback, without double toast or Network Error', async () => {
    const user = userEvent.setup()
    putSpy
      .mockRejectedValueOnce({
        response: { status: 400, data: { detail: '满分必须大于0' } },
        message: 'Request failed with status code 400',
      })
      .mockRejectedValueOnce({ message: 'Network Error' })

    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    await user.click(screen.getByRole('button', { name: '本场满分设置' }))
    await screen.findByRole('dialog')

    const mathRow = within(screen.getByRole('dialog')).getByText('数学', { selector: 'td' }).closest('tr')!
    const input = within(mathRow).getByRole('spinbutton')
    await user.clear(input)
    await user.type(input, '130')
    await user.click(within(mathRow).getByRole('button', { name: '保存' }))

    await waitFor(() => {
      expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('满分必须大于0')
    })
    expect(screen.queryByText(/Request failed with status code/)).toBeNull()

    await user.clear(input)
    await user.type(input, '135')
    await user.click(within(mathRow).getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toHaveTextContent('保存本场满分失败')
    })
    expect(screen.queryByText('Network Error')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('shows Empty without report request or charts when exam list is empty', async () => {
    setupMocks(createReport(), [])
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('该班级本学期暂无成绩数据')
    expect(reportCallCount(getSpy)).toBe(0)
    expect(echartsMockInstances).toHaveLength(0)
  })

  it('reloads report when exam select changes', async () => {
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    const select = screen.getByLabelText('选择考试')
    fireEvent.change(select, { target: { value: '月考|2026-10-15' } })
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
        params: { class_id: 1, semester: '2026秋季', exam_key: '月考|2026-10-15' },
      })
    })
  })

  it('renders report 400 detail inline and network failure with localized message without double toast or Network Error', async () => {
    setupMocks()
    getSpy.mockImplementation((url: string) => {
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') {
        return Promise.reject({ response: { data: { detail: '考试报告无权限查看' } }, message: 'Request failed' })
      }
      return Promise.resolve([])
    })
    const first = renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('考试报告无权限查看')
    expect(toastMock.error).not.toHaveBeenCalled()
    first.unmount()

    getSpy.mockImplementation((url: string) => {
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') return Promise.reject({ message: 'Network Error' })
      return Promise.resolve([])
    })
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('加载考试报告失败')
    expect(screen.queryByText('Network Error')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('reloads exams and report when classId or semester props change and disposes charts on unmount', async () => {
    const view = renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    await waitFor(() => expect(echartsMockInstances.length).toBe(2))
    const instances = [...echartsMockInstances]

    view.rerender(<ExamReport classId={2} semester="2027春季" />)
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/analytics/exams', {
        params: { class_id: 2, semester: '2027春季' },
      })
    })
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
        params: { class_id: 2, semester: '2027春季', exam_key: '期中考试|2026-11-20' },
      })
    })

    view.unmount()
    for (const inst of instances) {
      expect(inst.dispose).toHaveBeenCalled()
    }
  })

  it('loads grade averages, saves modified items via POST and deletes cleared existing rows via DELETE', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    const initialReportCalls = reportCallCount(getSpy)

    await user.click(screen.getByRole('button', { name: '录入年级均分' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('年级单科平均分录入（本场考试）')).toBeTruthy()
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        params: { semester: '2026秋季', exam_type: '期中考试', exam_date: '2026-11-20' },
      })
    })

    const mathInput = within(dialog).getByLabelText('数学 年级平均分')
    const engInput = within(dialog).getByLabelText('英语 年级平均分')
    await waitFor(() => expect(mathInput).toHaveValue('80'))
    await waitFor(() => expect(engInput).toHaveValue('85'))

    await user.clear(mathInput)
    expect(mathInput).toHaveValue('')
    await user.clear(engInput)
    await user.type(engInput, '88')

    const submitBtn = within(dialog).getByRole('button', { name: '保存（1 科）' })
    await user.click(submitBtn)

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        semester: '2026秋季',
        exam_type: '期中考试',
        exam_date: '2026-11-20',
        items: [{ subject_id: 2, avg_score: 88 }],
      })
    })
    expect(deleteSpy).toHaveBeenCalledWith('/scores/grade-averages/500')
    expect(deleteSpy).not.toHaveBeenCalledWith('/scores/grade-averages/501')
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('年级均分已保存'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(reportCallCount(getSpy)).toBeGreaterThan(initialReportCalls)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('radar grade tooltip rate matches entered grade_avg_entered (85%) rather than school grade_avg (80%) when both present', async () => {
    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    await waitFor(() => expect(findLatestOptionBySeriesType('radar')).toBeTruthy())

    const radarOpt = findLatestOptionBySeriesType('radar') as AnyRecord
    const formatter = (radarOpt.tooltip as { formatter: (p: unknown) => string }).formatter
    const gradeTip = formatter({ dataIndex: 1, seriesName: '年级', name: '年级' })
    const lines = gradeTip.split('<br/>')
    const mathLine = lines.find((l) => l.includes('数学')) ?? ''
    const engLine = lines.find((l) => l.includes('英语')) ?? ''

    expect(mathLine).toContain('120/150')
    expect(mathLine).toContain('80%')
    expect(engLine).toContain('85/100')
    expect(engLine).toContain('85%')
    expect(engLine).not.toContain('80%')
  })

  it('resets onlyChanged on manual exam switch to first exam (prev_exam null) and keeps full ranking visible', async () => {
    const user = userEvent.setup()
    const baseRankings = createReport().rankings
    const firstReport = createReport({
      exam: { key: '月考|2026-10-15', label: '2026-10-15 月考', exam_type: '月考', date: '2026-10-15' },
      prev_exam: null,
      rankings: baseRankings.map((r) => ({ ...r, prev_rank: null, rank_change: null })),
    })
    const lastReport = createReport()
    getSpy.mockImplementation((url: string, config?: unknown) => {
      const params = (config as { params?: AnyRecord } | undefined)?.params ?? {}
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') {
        return Promise.resolve(
          params.exam_key === '月考|2026-10-15' ? firstReport : lastReport,
        )
      }
      return Promise.resolve([])
    })

    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('张三')
    await user.click(screen.getByRole('checkbox', { name: '只看有变化的学生' }))
    expect(screen.getByText('张三')).toBeTruthy()
    expect(screen.queryByText('李四')).toBeNull()

    fireEvent.change(screen.getByLabelText('选择考试'), {
      target: { value: '月考|2026-10-15' },
    })
    await screen.findByText('名次与进退步（按折算总分排名；— 本学期首场考试，无对照 —）')

    for (const name of ['张三', '李四', '王五', '赵六', '钱七']) {
      expect(screen.getByText(name)).toBeTruthy()
    }
    expect(screen.getByTestId('rank-change-105')).toHaveTextContent('—')
    expect(screen.queryByText('暂无符合条件的名次记录')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: '只看有变化的学生' })).toBeNull()
  })

  it('ignores stale slow getGradeAverages response after Cancel and reopening another exam dialog', async () => {
    const user = userEvent.setup()
    type GradeRow = { id: number; subject_id: number; avg_score: number }
    const aDeferred = deferred<GradeRow[]>()
    const reportA = createReport({
      exam: { key: '月考|2026-10-15', label: '2026-10-15 月考', exam_type: '月考', date: '2026-10-15' },
      prev_exam: null,
      summary: { ...createReport().summary, avg: 61.2 },
    })
    const reportB = createReport()

    getSpy.mockImplementation((url: string, config?: unknown) => {
      const params = (config as { params?: AnyRecord } | undefined)?.params ?? {}
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') {
        return Promise.resolve(params.exam_key === '月考|2026-10-15' ? reportA : reportB)
      }
      if (url === '/scores/grade-averages') {
        if (params.exam_date === '2026-10-15') return aDeferred.promise
        return Promise.resolve([
          { id: 8001, subject_id: 1, avg_score: 88 },
          { id: 8002, subject_id: 2, avg_score: 88 },
        ])
      }
      return Promise.resolve([])
    })

    renderWithProviders(<ExamReport classId={1} semester="2026秋季" defaultExamType="月考" />)
    await screen.findByText('61.2%')
    await screen.findByText('名次与进退步（按折算总分排名；— 本学期首场考试，无对照 —）')

    await user.click(screen.getByRole('button', { name: '录入年级均分' }))
    const aDialog = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/scores/grade-averages', {
        params: { semester: '2026秋季', exam_type: '月考', exam_date: '2026-10-15' },
      })
    })
    await user.click(within(aDialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.change(screen.getByLabelText('选择考试'), {
      target: { value: '期中考试|2026-11-20' },
    })
    await screen.findByText('78.5%')
    await screen.findByText('进退步对照：2026-10-15 月考')

    await user.click(screen.getByRole('button', { name: '录入年级均分' }))
    const bDialog = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(within(bDialog).getByLabelText('数学 年级平均分')).toHaveValue('88')
      expect(within(bDialog).getByLabelText('英语 年级平均分')).toHaveValue('88')
    })

    await act(async () => {
      aDeferred.resolve([
        { id: 9001, subject_id: 1, avg_score: 55 },
        { id: 9002, subject_id: 2, avg_score: 55 },
      ])
      await aDeferred.promise
      await Promise.resolve()
    })

    expect(within(bDialog).getByLabelText('数学 年级平均分')).toHaveValue('88')
    expect(within(bDialog).getByLabelText('英语 年级平均分')).toHaveValue('88')

    await user.click(within(bDialog).getByRole('button', { name: '保存（2 科）' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('年级均分已保存'))
    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(postSpy).toHaveBeenCalledWith('/scores/grade-averages', {
      semester: '2026秋季',
      exam_type: '期中考试',
      exam_date: '2026-11-20',
      items: [
        { subject_id: 1, avg_score: 88 },
        { subject_id: 2, avg_score: 88 },
      ],
    })
    expect(deleteSpy).not.toHaveBeenCalled()
    expect(deleteSpy).not.toHaveBeenCalledWith('/scores/grade-averages/9001')
    expect(deleteSpy).not.toHaveBeenCalledWith('/scores/grade-averages/9002')
  })

  it('saves grade averages serially, stops on failure, resyncs ids via GET and retries without re-deleting id 11', async () => {
    const user = userEvent.setup()
    let gradeAvgRows = [
      { id: 11, subject_id: 1, avg_score: 80 },
      { id: 12, subject_id: 2, avg_score: 85 },
    ]
    let failOnId12 = true

    getSpy.mockImplementation((url: string) => {
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') return Promise.resolve(createReport())
      if (url === '/scores/grade-averages') {
        return Promise.resolve(gradeAvgRows.map((r) => ({ ...r })))
      }
      return Promise.resolve([])
    })
    deleteSpy.mockImplementation((url: string) => {
      if (url === '/scores/grade-averages/11') {
        gradeAvgRows = gradeAvgRows.filter((r) => r.id !== 11)
        return Promise.resolve({ message: 'ok' })
      }
      if (url === '/scores/grade-averages/12') {
        if (failOnId12) {
          return Promise.reject({
            response: { status: 409, data: { detail: '记录12删除冲突' } },
            message: 'Request failed with status code 409',
          })
        }
        gradeAvgRows = gradeAvgRows.filter((r) => r.id !== 12)
        return Promise.resolve({ message: 'ok' })
      }
      return Promise.resolve({ message: 'ok' })
    })

    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    await user.click(screen.getByRole('button', { name: '录入年级均分' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(within(dialog).getByLabelText('数学 年级平均分')).toHaveValue('80')
      expect(within(dialog).getByLabelText('英语 年级平均分')).toHaveValue('85')
    })

    await user.clear(within(dialog).getByLabelText('数学 年级平均分'))
    await user.clear(within(dialog).getByLabelText('英语 年级平均分'))
    await user.click(within(dialog).getByRole('button', { name: '保存（0 科）' }))

    await waitFor(() => {
      expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('记录12删除冲突')
    })
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(postSpy).not.toHaveBeenCalled()

    const deleteUrls = () => deleteSpy.mock.calls.map((c) => String(c[0]))
    expect(deleteUrls()).toEqual([
      '/scores/grade-averages/11',
      '/scores/grade-averages/12',
    ])
    const gradeAvgGetCalls = getSpy.mock.calls.filter((c) => c[0] === '/scores/grade-averages')
    expect(gradeAvgGetCalls.length).toBeGreaterThanOrEqual(2)
    await waitFor(() => {
      expect(within(screen.getByRole('dialog')).getByLabelText('英语 年级平均分')).toHaveValue('85')
    })
    expect(within(screen.getByRole('dialog')).getByLabelText('数学 年级平均分')).toHaveValue('')

    failOnId12 = false
    await user.clear(within(screen.getByRole('dialog')).getByLabelText('英语 年级平均分'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '保存（0 科）' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toastMock.success).toHaveBeenCalledWith('年级均分已保存')
    expect(deleteUrls()).toEqual([
      '/scores/grade-averages/11',
      '/scores/grade-averages/12',
      '/scores/grade-averages/12',
    ])
    expect(deleteUrls().filter((u) => u === '/scores/grade-averages/11')).toHaveLength(1)
  })

  it('keeps original save error and drops confirmed deleted ids when resync GET also fails', async () => {
    const user = userEvent.setup()
    let gradeAvgRows = [
      { id: 11, subject_id: 1, avg_score: 80 },
      { id: 12, subject_id: 2, avg_score: 85 },
    ]
    let failOnId12 = true
    let failNextGet = false

    getSpy.mockImplementation((url: string) => {
      if (url === '/analytics/exams') return Promise.resolve(sampleExams)
      if (url === '/analytics/exam-report') return Promise.resolve(createReport())
      if (url === '/scores/grade-averages') {
        if (failNextGet) {
          failNextGet = false
          return Promise.reject({
            response: { status: 500, data: { detail: '重拉列表也失败' } },
            message: 'Request failed with status code 500',
          })
        }
        return Promise.resolve(gradeAvgRows.map((r) => ({ ...r })))
      }
      return Promise.resolve([])
    })
    deleteSpy.mockImplementation((url: string) => {
      if (url === '/scores/grade-averages/11') {
        gradeAvgRows = gradeAvgRows.filter((r) => r.id !== 11)
        return Promise.resolve({ message: 'ok' })
      }
      if (url === '/scores/grade-averages/12') {
        if (failOnId12) {
          failNextGet = true
          return Promise.reject({
            response: { status: 500, data: { detail: '原始删除12失败' } },
            message: 'Request failed with status code 500',
          })
        }
        gradeAvgRows = gradeAvgRows.filter((r) => r.id !== 12)
      }
      return Promise.resolve({ message: 'ok' })
    })

    renderWithProviders(<ExamReport classId={1} semester="2026秋季" />)
    await screen.findByText('参考人数')
    await user.click(screen.getByRole('button', { name: '录入年级均分' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(within(dialog).getByLabelText('数学 年级平均分')).toHaveValue('80')
    })

    await user.clear(within(dialog).getByLabelText('数学 年级平均分'))
    await user.clear(within(dialog).getByLabelText('英语 年级平均分'))
    await user.click(within(dialog).getByRole('button', { name: '保存（0 科）' }))

    await waitFor(() => {
      expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('原始删除12失败')
    })
    expect(within(screen.getByRole('dialog')).getByRole('alert')).not.toHaveTextContent('重拉列表也失败')
    expect(toastMock.success).not.toHaveBeenCalled()

    failOnId12 = false
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '保存（0 科）' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toastMock.success).toHaveBeenCalledWith('年级均分已保存')

    const deleteUrls = deleteSpy.mock.calls.map((c) => String(c[0]))
    expect(deleteUrls).toEqual([
      '/scores/grade-averages/11',
      '/scores/grade-averages/12',
      '/scores/grade-averages/12',
    ])
  })
})
