import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import { echartsMockInstances, resetEChartsMock } from '../../../../../tests/frontend/echarts-mock'
import ScoreAnalysisPage from './ScoreAnalysisPage'

vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))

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
  { id: 2, name: '2026秋季', year: 2026, is_active: true },
  { id: 1, name: '2026春季', year: 2026, is_active: false },
]

const exams = [
  { key: '月考|2026-09-15', label: '2026-09-15 月考', exam_type: '月考', date: '2026-09-15', student_count: 40 },
  { key: '期中考试|2026-11-01', label: '2026-11-01 期中考试', exam_type: '期中考试', date: '2026-11-01', student_count: 40 },
  { key: '月考|2026-12-05', label: '2026-12-05 月考', exam_type: '月考', date: '2026-12-05', student_count: 39 },
]

function buildReport(examKey: string) {
  const found = exams.find((e) => e.key === examKey) ?? exams[exams.length - 1]
  return {
    exam: { key: found.key, label: found.label, exam_type: found.exam_type, date: found.date },
    prev_exam: null,
    summary: {
      student_count: 40,
      avg: 80,
      median: 81,
      max: 95,
      min: 50,
      std_dev: 10,
      excellent_rate: 30,
      pass_rate: 90,
      low_rate: 2,
    },
    subjects: [
      {
        subject_id: 101,
        subject_name: '语文',
        full_score: 120,
        avg: 90,
        score_rate: 75,
        max: 110,
        min: 60,
        std_dev: 8,
        excellent_rate: 20,
        pass_rate: 95,
        low_rate: 0,
        grade_avg: 76,
        grade_avg_entered: null,
      },
    ],
    segments: [{ label: '70-80', count: 10 }],
    rankings: [],
    critical: { excellence: [], pass: [] },
  }
}

describe('ScoreAnalysisPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>

  beforeEach(() => {
    resetEChartsMock()
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string, config?: unknown) => {
      if (url === '/classes') return Promise.resolve(classes)
      if (url === '/semesters') return Promise.resolve(semesters)
      if (url === '/subjects') {
        return Promise.resolve([
          { id: 101, name: '语文', full_score: 120 },
          { id: 102, name: '数学', full_score: 150 },
        ])
      }
      if (url === '/students') {
        return Promise.resolve({
          total: 2,
          data: [
            { id: 11, name: '张三', class_id: 2 },
            { id: 12, name: '李四', class_id: 2 },
          ],
        })
      }
      if (url === '/analytics/exams') return Promise.resolve(exams)
      if (url === '/analytics/exam-report') {
        const params = (config as { params?: { exam_key?: string } } | undefined)?.params
        return Promise.resolve(buildReport(params?.exam_key ?? exams[exams.length - 1].key))
      }
      return Promise.resolve([])
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    resetEChartsMock()
  })

  it('defaults semester to semesters[0].name and shows Empty without class_id query', async () => {
    renderWithProviders(<ScoreAnalysisPage />, { route: '/analysis' })
    await screen.findByText('请先选择班级和学期')
    expect(screen.getByLabelText('选择学期')).toHaveValue('2026秋季')
    expect(screen.getByLabelText('选择班级')).toHaveValue('')
    expect(screen.getByRole('heading', { name: '成绩分析' })).toBeTruthy()
    expect(getSpy.mock.calls.some((c) => c[0] === '/students')).toBe(false)
    expect(getSpy.mock.calls.some((c) => c[0] === '/analytics/exams')).toBe(false)
    expect(echartsMockInstances).toHaveLength(0)
  })

  it('inherits class_id, semester, exam_type and subject_id from URL query with report tab active by default', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?class_id=2&semester=2026春季&exam_type=月考&subject_id=102',
    })

    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择班级')).toHaveValue('2')
    expect(screen.getByLabelText('选择学期')).toHaveValue('2026春季')
    expect(screen.getByLabelText('选择考试')).toHaveValue('月考|2026-12-05')

    expect(getSpy).toHaveBeenCalledWith('/students', {
      params: { class_id: 2, page: 1, page_size: 1000 },
    })
    expect(getSpy).toHaveBeenCalledWith('/analytics/exams', {
      params: { class_id: 2, semester: '2026春季' },
    })
    expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
      params: { class_id: 2, semester: '2026春季', exam_key: '月考|2026-12-05' },
    })

    const reportTab = screen.getByRole('tab', { name: '考试报告' })
    const studentTab = screen.getByRole('tab', { name: '学生分析' })
    expect(reportTab.getAttribute('aria-selected')).toBe('true')
    expect(studentTab.getAttribute('aria-selected')).toBe('false')

    await user.click(studentTab)
    expect(studentTab.getAttribute('aria-selected')).toBe('true')
    expect(reportTab.getAttribute('aria-selected')).toBe('false')
    expect(within(screen.getByRole('tabpanel')).getByLabelText('选择学生')).toBeTruthy()
    expect(screen.getByRole('option', { name: '张三' })).toBeTruthy()
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('102'))

    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]')) as HTMLElement[]
    expect(panels).toHaveLength(2)
    const hiddenPanel = panels.find((p) => p.hidden)
    const visiblePanel = panels.find((p) => !p.hidden)
    expect(hiddenPanel).toBeTruthy()
    expect(visiblePanel).toBeTruthy()
    expect(within(visiblePanel!).getByLabelText('选择学生')).toBeTruthy()
  })

  it('preselects exact exam session when exam_date and exam_type are provided', async () => {
    renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?class_id=2&semester=2026秋季&exam_type=月考&exam_date=2026-09-15',
    })
    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择考试')).toHaveValue('月考|2026-09-15')
    expect(getSpy).toHaveBeenCalledWith('/analytics/exam-report', {
      params: { class_id: 2, semester: '2026秋季', exam_key: '月考|2026-09-15' },
    })
  })

  it('falls back safely for unknown class_id and unknown semester query values', async () => {
    const first = renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?class_id=999&semester=未知学期',
    })
    await screen.findByText('请先选择班级和学期')
    expect(screen.getByLabelText('选择班级')).toHaveValue('')
    expect(screen.getByLabelText('选择学期')).toHaveValue('2026秋季')
    first.unmount()

    renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?class_id=abc',
    })
    await screen.findByText('请先选择班级和学期')
    expect(screen.getByLabelText('选择班级')).toHaveValue('')
  })

  it('ignores invalid subject_id and invalid exam_date without crashing', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?class_id=1&subject_id=xyz&exam_date=2026-02-30',
    })
    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择考试')).toHaveValue('月考|2026-12-05')

    await user.click(screen.getByRole('tab', { name: '学生分析' }))
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('101'))
  })

  it('supports alias keys classId/subjectId/examDate when canonical keys are absent and prefers snake_case first', async () => {
    const first = renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?classId=2&subjectId=102&examDate=2026-09-15&exam_type=月考',
    })
    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择班级')).toHaveValue('2')
    expect(screen.getByLabelText('选择考试')).toHaveValue('月考|2026-09-15')
    await waitFor(() => expect(screen.getByLabelText('选择对比科目')).toHaveValue('102'))
    first.unmount()

    renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?class_id=1&classId=2',
    })
    await screen.findByText('参考人数')
    expect(screen.getByLabelText('选择班级')).toHaveValue('1')
  })

  it('supports optional tab=student query and loads students on manual class change', async () => {
    renderWithProviders(<ScoreAnalysisPage />, {
      route: '/analysis?class_id=1&tab=student',
    })
    await screen.findByLabelText('选择学生')
    expect(screen.getByRole('tab', { name: '学生分析' }).getAttribute('aria-selected')).toBe('true')
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: { class_id: 1, page: 1, page_size: 1000 },
      })
    })

    fireEvent.change(screen.getByLabelText('选择班级'), { target: { value: '2' } })
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: { class_id: 2, page: 1, page_size: 1000 },
      })
    })
    fireEvent.change(screen.getByLabelText('选择班级'), { target: { value: '' } })
    await screen.findByText('请先选择班级和学期')

    fireEvent.change(screen.getByLabelText('选择学期'), { target: { value: '2026春季' } })
    expect(screen.getByLabelText('选择学期')).toHaveValue('2026春季')
  })

  it('renders inline dictionary errors with detail and localized fallback without double toast', async () => {
    getSpy.mockImplementation((url: string) => {
      if (url === '/classes') {
        return Promise.reject({
          response: { status: 400, data: { detail: '班级列表无权限' } },
          message: 'Network Error',
        })
      }
      if (url === '/semesters') return Promise.reject({ message: 'Network Error' })
      return Promise.resolve([])
    })
    renderWithProviders(<ScoreAnalysisPage />, { route: '/analysis?class_id=1' })
    await screen.findByText('班级列表无权限')
    await screen.findByText('加载学期失败')
    expect(screen.queryByText('Network Error')).toBeNull()
    expect(screen.queryByText('Request failed with status code 400')).toBeNull()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('renders inline students list error without double toast and keeps tabs usable', async () => {
    getSpy.mockImplementation((url: string) => {
      if (url === '/classes') return Promise.resolve(classes)
      if (url === '/semesters') return Promise.resolve(semesters)
      if (url === '/students') {
        return Promise.reject({ response: { data: { detail: '学生列表受限' } }, message: 'Network Error' })
      }
      if (url === '/subjects') return Promise.resolve([{ id: 101, name: '语文', full_score: 120 }])
      if (url === '/analytics/exams') return Promise.resolve(exams)
      if (url === '/analytics/exam-report') return Promise.resolve(buildReport(exams[2].key))
      return Promise.resolve([])
    })
    renderWithProviders(<ScoreAnalysisPage />, { route: '/analysis?class_id=1' })
    await screen.findByText('学生列表受限')
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(screen.getByRole('tab', { name: '考试报告' })).toBeTruthy()
  })
})
