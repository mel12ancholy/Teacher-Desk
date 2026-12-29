import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { changeAppLocale } from '@teacher-desk/i18n'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import ScoresPage from './ScoresPage'
import { getScores } from './api'
import type { ParentScoreItem } from '../../shared/types'

vi.mock('./api', () => ({
  getScores: vi.fn(),
}))

const mockGetScores = vi.mocked(getScores)

const rowMath: ParentScoreItem & { full_score: number } = {
  id: 1,
  subject_name: '数学',
  score: 85,
  exam_type: 'midterm',
  exam_date: '2025-11-10',
  semester: '2025-2',
  full_score: 120,
}

const rowChinese: ParentScoreItem = {
  id: 2,
  subject_name: '语文',
  score: 92,
  exam_type: 'final',
  exam_date: '2025-12-20',
  semester: '2025-1',
}

function renderScores(locale = 'zh-CN') {
  return renderWithProviders(
    <Routes>
      <Route path="/scores" element={<ScoresPage />} />
      <Route path="/home" element={<div data-testid="home-target">home</div>} />
    </Routes>,
    { route: '/scores', locale },
  )
}

/**
 * 25 rows across three 10-row server pages:
 * - items 1..10 (server page 1): 语文 midterm score 50 only (no target subject 物理)
 * - items 11..20 (server page 2): 物理 midterm score 80
 * - items 21..22 (server page 3): 物理 midterm score 90
 * - items 23..25 (server page 3): 物理 final score 60
 */
function buildCrossPageScores(): ParentScoreItem[] {
  const rows: ParentScoreItem[] = []
  for (let id = 1; id <= 10; id += 1) {
    rows.push({
      id,
      subject_name: '语文',
      score: 50,
      exam_type: 'midterm',
      exam_date: '2025-11-01',
      semester: '2025-2',
    })
  }
  for (let id = 11; id <= 20; id += 1) {
    rows.push({
      id,
      subject_name: '物理',
      score: 80,
      exam_type: 'midterm',
      exam_date: '2025-11-15',
      semester: '2025-2',
    })
  }
  for (let id = 21; id <= 22; id += 1) {
    rows.push({
      id,
      subject_name: '物理',
      score: 90,
      exam_type: 'midterm',
      exam_date: '2025-11-20',
      semester: '2025-2',
    })
  }
  for (let id = 23; id <= 25; id += 1) {
    rows.push({
      id,
      subject_name: '物理',
      score: 60,
      exam_type: 'final',
      exam_date: '2025-12-20',
      semester: '2025-2',
    })
  }
  return rows
}

/** Simulates a backend that returns fixed-size chunks per page regardless of requested page_size. */
function mockServerChunks(source: ParentScoreItem[], serverChunkSize = 10) {
  mockGetScores.mockImplementation(async (_code, params) => {
    const page = params?.page ?? 1
    const start = (page - 1) * serverChunkSize
    return {
      total: source.length,
      student_name: '小明',
      scores: source.slice(start, start + serverChunkSize),
    }
  })
}

function statValue(title: string): string {
  return screen.getByText(title).nextElementSibling?.textContent ?? ''
}

describe('ScoresPage', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('parent_code', 'ABCD1234')
    await changeAppLocale('zh-CN')
    vi.clearAllMocks()
  })

  afterEach(async () => {
    cleanup()
    await changeAppLocale('zh-CN')
    localStorage.clear()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('renders raw score 85 with legacy exam/date/semester info and never scaled percentage value', async () => {
    mockGetScores.mockResolvedValueOnce({ total: 1, student_name: '小明', scores: [rowMath] })
    renderScores()

    expect(await screen.findByText('85')).toBeInTheDocument()
    expect(screen.queryByText(/70\.8/)).toBeNull()
    expect(screen.queryByText('70.83')).toBeNull()
    expect(screen.queryByText(/85\s*\/\s*120/)).toBeNull()

    const list = screen.getByTestId('scores-list')
    expect(within(list).getByText('数学')).toBeInTheDocument()
    expect(within(list).getByText('期中')).toBeInTheDocument()
    expect(within(list).getByText('2025-2')).toBeInTheDocument()
    expect(mockGetScores).toHaveBeenCalledWith('ABCD1234', { semester: '', page: 1, page_size: 100 })
  })

  it('computes legacy raw average to 1 decimal place on current page without percent scaling', async () => {
    mockGetScores.mockResolvedValueOnce({
      total: 2,
      student_name: '小明',
      scores: [rowMath, { ...rowChinese, score: 80 }],
    })
    renderScores()
    // (85 + 80) / 2 = 82.5 raw points, never scaled to a percent.
    expect(await screen.findByText('82.5')).toBeInTheDocument()
  })

  it('re-queries server with selected semester param on semester change', async () => {
    mockGetScores.mockResolvedValue({ total: 1, student_name: '小明', scores: [rowMath] })
    const user = userEvent.setup()
    renderScores()
    await screen.findByText('85')

    await user.selectOptions(screen.getByRole('combobox', { name: '学期' }), '2025-1')
    await waitFor(() => {
      expect(mockGetScores).toHaveBeenCalledWith('ABCD1234', { semester: '2025-1', page: 1, page_size: 100 })
    })
  })

  it('filters displayed score cards by subject and exam type client-side', async () => {
    mockGetScores.mockResolvedValue({ total: 2, student_name: '小明', scores: [rowMath, rowChinese] })
    const user = userEvent.setup()
    renderScores()

    await screen.findByText('85')
    const list = screen.getByTestId('scores-list')
    expect(within(list).getByText('语文')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: '科目' }), '数学')
    await waitFor(() => {
      expect(within(list).queryByText('语文')).toBeNull()
    })
    expect(within(list).getByText('数学')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: '科目' }), '')
    expect(within(list).getByText('语文')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: '考试类型' }), 'final')
    await waitFor(() => {
      expect(within(list).queryByText('数学')).toBeNull()
    })
    expect(within(list).getByText('语文')).toBeInTheDocument()
  })

  it('paginates client-side with 10 rows per page slice without refetching on page change', async () => {
    mockGetScores.mockResolvedValue({ total: 25, student_name: '小明', scores: buildCrossPageScores() })
    const user = userEvent.setup()
    renderScores()

    await screen.findAllByText('50')
    expect(mockGetScores).toHaveBeenCalledTimes(1)
    expect(mockGetScores).toHaveBeenLastCalledWith('ABCD1234', {
      semester: '',
      page: 1,
      page_size: 100,
    })

    const page1List = screen.getByTestId('scores-list')
    expect(within(page1List).getAllByText('50')).toHaveLength(10)
    expect(within(page1List).queryByText('80')).toBeNull()

    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page')
    })
    const page2List = screen.getByTestId('scores-list')
    expect(within(page2List).getAllByText('80')).toHaveLength(10)
    expect(within(page2List).queryByText('50')).toBeNull()
    expect(screen.getByText('共 25 条')).toBeInTheDocument()
    expect(mockGetScores).toHaveBeenCalledTimes(1)
  })

  it('fetches all server pages with page_size=100 until total and exposes cross-page subject options', async () => {
    mockServerChunks(buildCrossPageScores(), 10)
    renderScores()

    const subjectSelect = (await screen.findByRole('combobox', { name: '科目' })) as HTMLSelectElement
    await waitFor(() => {
      expect(within(subjectSelect).queryByRole('option', { name: '物理' })).not.toBeNull()
    })

    const optionValues = within(subjectSelect)
      .getAllByRole('option')
      .map((opt) => (opt as HTMLOptionElement).value)
    expect(optionValues).toEqual(['', '物理', '语文'])

    expect(mockGetScores).toHaveBeenNthCalledWith(1, 'ABCD1234', { semester: '', page: 1, page_size: 100 })
    expect(mockGetScores).toHaveBeenNthCalledWith(2, 'ABCD1234', { semester: '', page: 2, page_size: 100 })
    expect(mockGetScores).toHaveBeenNthCalledWith(3, 'ABCD1234', { semester: '', page: 3, page_size: 100 })
    await waitFor(() => expect(mockGetScores).toHaveBeenCalledTimes(3))

    // Initial unfiltered page 1 slice is items 1..10 from server pages 1-3.
    expect(screen.getByText('共 25 条')).toBeInTheDocument()
    expect(statValue('考试次数')).toBe('25')
    expect(within(screen.getByTestId('scores-list')).getAllByText('50')).toHaveLength(10)
    expect(statValue('平均成绩')).toBe('50.0')
  })

  it('filters full cross-page dataset with matching filtered total, slice pagination and page-slice average', async () => {
    mockServerChunks(buildCrossPageScores(), 10)
    const user = userEvent.setup()
    renderScores()

    const subjectSelect = (await screen.findByRole('combobox', { name: '科目' })) as HTMLSelectElement
    await waitFor(() => {
      expect(within(subjectSelect).queryByRole('option', { name: '物理' })).not.toBeNull()
    })

    await user.selectOptions(subjectSelect, '物理')
    await waitFor(() => expect(screen.getByText('共 15 条')).toBeInTheDocument())
    expect(screen.queryByText('共 25 条')).toBeNull()
    expect(statValue('考试次数')).toBe('15')
    expect(screen.getByRole('button', { name: '1' })).toHaveAttribute('aria-current', 'page')

    // Filtered slice page 1 = ids 11..20 (10 rows of 80). Average of displayed slice = 80.0.
    const list1 = screen.getByTestId('scores-list')
    expect(within(list1).getAllByText('80')).toHaveLength(10)
    expect(within(list1).queryByText('90')).toBeNull()
    expect(within(list1).queryByText('60')).toBeNull()
    expect(statValue('平均成绩')).toBe('80.0')

    // Filtered slice page 2 = ids 21..25 (two 90 + three 60); avg = (180 + 180) / 5 = 72.0.
    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page')
    })
    const list2 = screen.getByTestId('scores-list')
    expect(within(list2).getAllByText('90')).toHaveLength(2)
    expect(within(list2).getAllByText('60')).toHaveLength(3)
    expect(within(list2).queryByText('80')).toBeNull()
    expect(statValue('平均成绩')).toBe('72.0')
    expect(screen.getByText('共 15 条')).toBeInTheDocument()
    expect(mockGetScores).toHaveBeenCalledTimes(3)
  })

  it('resets page to 1 when subject or exam type filter changes and shows empty state without contradictory count', async () => {
    mockServerChunks(buildCrossPageScores(), 10)
    const user = userEvent.setup()
    renderScores()

    const subjectSelect = (await screen.findByRole('combobox', { name: '科目' })) as HTMLSelectElement
    await waitFor(() => {
      expect(within(subjectSelect).queryByRole('option', { name: '物理' })).not.toBeNull()
    })

    await user.selectOptions(subjectSelect, '物理')
    await screen.findByText('共 15 条')
    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page')
    })

    // Switching exam type resets to page 1 even though 12 midterm rows span 2 pages.
    await user.selectOptions(screen.getByRole('combobox', { name: '考试类型' }), 'midterm')
    await waitFor(() => expect(screen.getByText('共 12 条')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '1' })).toHaveAttribute('aria-current', 'page')
    expect(within(screen.getByTestId('scores-list')).getAllByText('80')).toHaveLength(10)

    // Empty filter combination shows Empty and never a contradictory total count.
    await user.selectOptions(subjectSelect, '语文')
    await screen.findByText('共 10 条')
    await user.selectOptions(screen.getByRole('combobox', { name: '考试类型' }), 'final')
    expect(await screen.findByText('暂无成绩记录')).toBeInTheDocument()
    expect(screen.queryByText(/共 \d+ 条/)).toBeNull()
    expect(screen.queryByTestId('scores-list')).toBeNull()
    expect(statValue('考试次数')).toBe('0')
    expect(statValue('平均成绩')).toBe('-')
  })

  it('resets subject/exam filters and page when semester changes', async () => {
    const all = buildCrossPageScores()
    mockGetScores.mockImplementation(async (_code, params) => {
      const source = params?.semester === '2025-1' ? [rowChinese] : all
      const p = params?.page ?? 1
      return { total: source.length, student_name: '小明', scores: source.slice((p - 1) * 10, p * 10) }
    })
    const user = userEvent.setup()
    renderScores()

    const subjectSelect = (await screen.findByRole('combobox', { name: '科目' })) as HTMLSelectElement
    await waitFor(() => {
      expect(within(subjectSelect).queryByRole('option', { name: '物理' })).not.toBeNull()
    })

    await user.selectOptions(subjectSelect, '物理')
    await screen.findByText('共 15 条')
    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page')
    })

    await user.selectOptions(screen.getByRole('combobox', { name: '学期' }), '2025-1')
    await waitFor(() => {
      expect(mockGetScores).toHaveBeenLastCalledWith('ABCD1234', {
        semester: '2025-1',
        page: 1,
        page_size: 100,
      })
    })
    expect(await screen.findByText('92')).toBeInTheDocument()
    expect((screen.getByRole('combobox', { name: '科目' }) as HTMLSelectElement).value).toBe('')
    expect((screen.getByRole('combobox', { name: '考试类型' }) as HTMLSelectElement).value).toBe('')
    expect(screen.getByText('共 1 条')).toBeInTheDocument()
  })

  it('stops fetching when server returns an empty page before total and uses collected count', async () => {
    const pageOneRows = buildCrossPageScores().slice(0, 10)
    mockGetScores.mockImplementation(async (_code, params) => {
      if ((params?.page ?? 1) === 1) {
        return { total: 50, student_name: '小明', scores: pageOneRows }
      }
      return { total: 50, student_name: '小明', scores: [] }
    })
    renderScores()

    expect(await screen.findByText('共 10 条')).toBeInTheDocument()
    expect(mockGetScores).toHaveBeenCalledTimes(2)
    expect(mockGetScores).toHaveBeenNthCalledWith(2, 'ABCD1234', { semester: '', page: 2, page_size: 100 })
    expect(screen.queryByText('共 50 条')).toBeNull()
  })

  it('stops fetching after max page guard (100 pages) to avoid infinite loops', async () => {
    let call = 0
    mockGetScores.mockImplementation(async () => {
      call += 1
      const batch = call
      return {
        total: 100000,
        student_name: '小明',
        scores: Array.from({ length: 100 }, (_, idx) => ({
          id: batch * 1000 + idx,
          subject_name: '语文',
          score: 80,
          exam_type: 'midterm',
          exam_date: '2025-11-01',
          semester: '2025-2',
        })),
      }
    })
    renderScores()

    await screen.findByTestId('scores-list')
    expect(mockGetScores).toHaveBeenCalledTimes(100)
    expect(mockGetScores).toHaveBeenLastCalledWith('ABCD1234', {
      semester: '',
      page: 100,
      page_size: 100,
    })
  })

  it('renders localized Empty description when scores are empty', async () => {
    mockGetScores.mockResolvedValue({ total: 0, student_name: '小明', scores: [] })
    const { unmount } = renderScores('zh-CN')
    expect(await screen.findByText('暂无成绩记录')).toBeInTheDocument()
    unmount()

    renderScores('en-US')
    expect(await screen.findByText('No score records')).toBeInTheDocument()
  })

  it('shows error feedback on network failure and recovers via retry button', async () => {
    mockGetScores
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({ total: 1, student_name: '小明', scores: [rowMath] })
    const user = userEvent.setup()
    renderScores()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('成绩加载失败，请检查网络后重试')
    expect(screen.queryByText('暂无成绩记录')).toBeNull()

    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('85')).toBeInTheDocument()
    expect(mockGetScores).toHaveBeenCalledTimes(2)
  })

  it('back button navigates to /home with app-relative route', async () => {
    mockGetScores.mockResolvedValueOnce({ total: 0, student_name: '小明', scores: [] })
    const user = userEvent.setup()
    renderScores()
    await screen.findByText('暂无成绩记录')

    await user.click(screen.getByRole('button', { name: '返回首页' }))
    expect(await screen.findByTestId('home-target')).toBeInTheDocument()
  })
})
