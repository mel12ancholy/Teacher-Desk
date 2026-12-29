import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import ConductScoresPage from './ConductScoresPage'
import ConductDetailsPage from './ConductDetailsPage'

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return { ...actual, toast: toastMock }
})

const t = (key: string) => String(i18n.t(`conduct:${key}`))

const sampleClasses = [
  { id: 1, name: '一班', grade: 1, student_count: 2, created_at: '2026-09-01T00:00:00' },
  { id: 2, name: '二班', grade: 1, student_count: 1, created_at: '2026-09-01T00:00:00' },
]
const sampleSemesters = [
  { id: 3, name: '2026-1', year: 2026, is_active: true, created_at: '2026-09-01T00:00:00' },
  { id: 2, name: '2025-2', year: 2025, is_active: true, created_at: '2025-09-01T00:00:00' },
]
const studentsByClass: Record<number, { id: number; name: string; class_id: number }[]> = {
  1: [
    { id: 11, name: '张三', class_id: 1 },
    { id: 12, name: '李四', class_id: 1 },
  ],
  2: [{ id: 21, name: '王五', class_id: 2 }],
}

function seedAuth(role: string, classId?: number) {
  useAuthStore.setState({
    token: 'tok',
    userInfo: { id: 1, username: 'u', role, class_id: classId ?? null },
    isLoggedIn: true,
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
    classId,
  })
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>
}

describe('ConductScoresPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let classesFixture: typeof sampleClasses
  let semestersFixture: typeof sampleSemesters
  let summaryRequests: Record<string, unknown>[]
  let summaryError: unknown

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    localStorage.clear()
    await i18n.changeLanguage('zh-CN')
    seedAuth('admin', 1)
    classesFixture = [...sampleClasses]
    semestersFixture = [...sampleSemesters]
    summaryRequests = []
    summaryError = undefined
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/classes') return Promise.resolve(classesFixture as never)
      if (url === '/semesters') return Promise.resolve(semestersFixture as never)
      if (url === '/students') {
        const cid = Number(params.class_id ?? 0)
        const list = studentsByClass[cid] ?? []
        return Promise.resolve({ total: list.length, data: list } as never)
      }
      if (url === '/conduct/summary') {
        summaryRequests.push({ ...params })
        if (summaryError) {
          const err = summaryError
          summaryError = undefined
          return Promise.reject(err)
        }
        const termId = Number(params.term_id)
        const cid = params.class_id != null ? Number(params.class_id) : null
        const pool = cid != null ? (studentsByClass[cid] ?? []) : Object.values(studentsByClass).flat()
        const totals: Record<number, number> = { 11: 8, 12: -4, 21: 0 }
        const rows = pool.map((s) => ({
          student_id: s.id,
          student_name: s.name,
          term_id: termId,
          total_score: totals[s.id] ?? 0,
        }))
        return Promise.resolve(rows as never)
      }
      if (url === '/conduct/details') return Promise.resolve([] as never)
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)
  })

  afterEach(async () => {
    cleanup()
    await new Promise((resolve) => setTimeout(resolve, 10))
    vi.restoreAllMocks()
  })

  function renderScores(route = '/conduct-scores') {
    return renderWithProviders(
      <Routes>
        <Route path="/conduct-scores" element={<><LocationProbe /><ConductScoresPage /></>} />
        <Route path="/conduct-details" element={<><LocationProbe /><ConductDetailsPage /></>} />
      </Routes>,
      { route },
    )
  }

  it('loads default latest term and own class with exact summary query params and columns', async () => {
    renderScores()
    await screen.findByText('张三')
    expect(summaryRequests[0]).toEqual({
      term_id: 3,
      class_id: 1,
      sort_by: 'name',
      order: 'asc',
    })
    expect(screen.getByText('操行分记录')).toBeInTheDocument()
    expect(screen.getByText(t('conductScoreColumn'))).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '操行分汇总值' })).toBeInTheDocument()
    expect(screen.getByText('8')).toBeInTheDocument()
    expect(screen.getByText('-4')).toBeInTheDocument()
  })

  it('defaults non-admin teacher to own classId from authStore', async () => {
    seedAuth('class_teacher', 2)
    renderScores()
    await screen.findByText('王五')
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('2')
    expect(summaryRequests[0]).toMatchObject({ class_id: 2, term_id: 3 })
  })

  it('re-queries summary when class, term, sort_by or order changes and preserves cross-page params', async () => {
    renderScores()
    await screen.findByText('张三')

    fireEvent.change(screen.getByLabelText(t('classLabel')), { target: { value: '2' } })
    await waitFor(() =>
      expect(summaryRequests.at(-1)).toMatchObject({ class_id: 2, term_id: 3 }),
    )
    await screen.findByText('王五')

    fireEvent.change(screen.getByLabelText(t('sortByLabel')), { target: { value: 'score' } })
    await waitFor(() =>
      expect(summaryRequests.at(-1)).toMatchObject({ class_id: 2, sort_by: 'score' }),
    )
    fireEvent.change(screen.getByLabelText(t('sortOrderLabel')), { target: { value: 'desc' } })
    await waitFor(() =>
      expect(summaryRequests.at(-1)).toMatchObject({ sort_by: 'score', order: 'desc' }),
    )

    fireEvent.change(screen.getByLabelText(t('termLabel')), { target: { value: '2' } })
    await waitFor(() =>
      expect(summaryRequests.at(-1)).toMatchObject({ term_id: 2, class_id: 2, order: 'desc' }),
    )

    // Click 查看全部学生明细 -> /conduct-details?class_id=2&term_id=2 without student_id.
    fireEvent.click(screen.getByRole('button', { name: t('viewAllDetailsButton') }))
    await waitFor(() => {
      const loc = screen.getByTestId('location').textContent ?? ''
      expect(loc.startsWith('/conduct-details?')).toBe(true)
      const sp = new URLSearchParams(loc.split('?')[1])
      expect(sp.get('class_id')).toBe('2')
      expect(sp.get('term_id')).toBe('2')
      expect(sp.get('student_id')).toBeNull()
    })
  })

  it('navigates to /conduct-details with class_id, term_id and student_id on row click or 查看明细 button', async () => {
    const { unmount } = renderScores()
    await screen.findByText('张三')
    const row = screen.getByText('张三').closest('tr')!
    fireEvent.click(row)
    await waitFor(() => {
      const loc = screen.getByTestId('location').textContent ?? ''
      expect(loc.startsWith('/conduct-details?')).toBe(true)
      const sp = new URLSearchParams(loc.split('?')[1])
      expect(sp.get('class_id')).toBe('1')
      expect(sp.get('term_id')).toBe('3')
      expect(sp.get('student_id')).toBe('11')
    })
    unmount()

    renderScores()
    await screen.findByText('李四')
    const liRow = screen.getByText('李四').closest('tr')!
    fireEvent.click(within(liRow).getByRole('button', { name: t('viewDetailButton') }))
    await waitFor(() => {
      const loc = screen.getByTestId('location').textContent ?? ''
      const sp = new URLSearchParams(loc.split('?')[1])
      expect(sp.get('student_id')).toBe('12')
      expect(sp.get('class_id')).toBe('1')
      expect(sp.get('term_id')).toBe('3')
    })
  })

  it('initializes filters from URL class_id and term_id search params', async () => {
    renderScores('/conduct-scores?class_id=2&term_id=2')
    await screen.findByText('王五')
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('2')
    expect(screen.getByLabelText(t('termLabel'))).toHaveValue('2')
    expect(summaryRequests[0]).toMatchObject({ class_id: 2, term_id: 2 })
  })

  it('warns without requesting summary when classes or semesters lists are empty', async () => {
    classesFixture = []
    const first = renderScores()
    await screen.findByText(t('noClassesAvailable'))
    expect(summaryRequests).toHaveLength(0)
    first.unmount()

    classesFixture = [...sampleClasses]
    semestersFixture = []
    renderScores()
    await screen.findByText(t('selectTermFirst'))
    expect(summaryRequests).toHaveLength(0)
  })

  it('renders empty-state text when summary array is empty for existing filters', async () => {
    // Students exist but summary response can legitimately be [] when backend filters; mock empty once.
    getSpy.mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/classes') return Promise.resolve(sampleClasses as never)
      if (url === '/semesters') return Promise.resolve(sampleSemesters as never)
      if (url === '/conduct/summary') return Promise.resolve([] as never)
      if (url === '/conduct/details') return Promise.resolve([] as never)
      if (url === '/students') {
        const cid = Number(params.class_id ?? 0)
        return Promise.resolve({ total: (studentsByClass[cid] ?? []).length, data: studentsByClass[cid] ?? [] } as never)
      }
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)
    renderScores()
    await screen.findByText(t('summaryEmpty'))
  })

  it('displays backend 400/403 detail inline without toast.error and never leaks Network Error', async () => {
    summaryError = { response: { status: 403, data: { detail: '无权访问该班级' } } }
    renderScores()
    await screen.findByText('无权访问该班级')
    expect(toastMock.error).not.toHaveBeenCalled()

    // Trigger a network failure on filter change.
    getSpy.mockImplementation(((url: string) => {
      if (url === '/conduct/summary') return Promise.reject(new Error('Network Error'))
      if (url === '/classes') return Promise.resolve(sampleClasses as never)
      if (url === '/semesters') return Promise.resolve(sampleSemesters as never)
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)
    fireEvent.change(screen.getByLabelText(t('sortOrderLabel')), { target: { value: 'desc' } })
    await screen.findByText(t('summaryLoadFailed'))
    expect(screen.queryByText(/Network Error/)).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('renders no empty summary result Card when noClasses or noTerms warning is displayed', async () => {
    classesFixture = []
    const first = renderScores()
    await screen.findByText(t('noClassesAvailable'))
    const cardsWhenNoClasses = first.container.querySelectorAll('.bg-card')
    expect(cardsWhenNoClasses).toHaveLength(1)
    for (const card of cardsWhenNoClasses) {
      expect((card.textContent ?? '').trim().length).toBeGreaterThan(0)
    }
    first.unmount()

    classesFixture = [...sampleClasses]
    semestersFixture = []
    const second = renderScores()
    await screen.findByText(t('selectTermFirst'))
    const cardsWhenNoTerms = second.container.querySelectorAll('.bg-card')
    expect(cardsWhenNoTerms).toHaveLength(1)
    for (const card of cardsWhenNoTerms) {
      expect((card.textContent ?? '').trim().length).toBeGreaterThan(0)
    }
  })

  it('hides empty summary result Card while summary error is shown and restores card after recovery', async () => {
    summaryError = { response: { status: 403, data: { detail: '汇总读取失败详情' } } }
    const { container } = renderScores()
    await screen.findByText('汇总读取失败详情')
    const cardsOnError = container.querySelectorAll('.bg-card')
    expect(cardsOnError).toHaveLength(1)
    expect((cardsOnError[0].textContent ?? '').trim().length).toBeGreaterThan(0)
    expect(toastMock.error).not.toHaveBeenCalled()

    // Next summary request succeeds -> result card with rows is rendered again.
    fireEvent.change(screen.getByLabelText(t('sortOrderLabel')), { target: { value: 'desc' } })
    await screen.findByText('张三')
    expect(container.querySelectorAll('.bg-card').length).toBeGreaterThan(1)
  })
})
