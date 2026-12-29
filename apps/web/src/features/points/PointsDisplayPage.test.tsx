import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import PointsDisplayPage from './PointsDisplayPage'

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return {
    ...actual,
    toast: toastMock,
  }
})

const t = (key: string, vars?: Record<string, string | number>) =>
  String(vars ? i18n.t(`points:${key}`, vars) : i18n.t(`points:${key}`))

const classes = [
  { id: 1, name: '初一1班' },
  { id: 2, name: '初一2班' },
]

const rankingRows = [
  { student_id: 11, student_name: '张三', class_name: '初一1班', total_points: 120, rank: 1 },
  { student_id: 12, student_name: '李四', class_name: '初一2班', total_points: 95, rank: 2 },
  { student_id: 13, student_name: '王五', class_name: '初一1班', total_points: 80, rank: 3 },
  { student_id: 14, student_name: '赵六', class_name: '初一2班', total_points: 70, rank: 4 },
]

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve()
  }
}

function rankingCalls(getSpy: { mock: { calls: unknown[][] } }) {
  return getSpy.mock.calls
    .filter((c) => c[0] === '/points/ranking')
    .map((c) => ((c[1] as { params?: Record<string, unknown> } | undefined)?.params ?? {}))
}

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="display-location">{`${loc.pathname}${loc.search}`}</div>
}

function ExternalNavButton() {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => navigate('/points-display?class_id=2&interval=0', { replace: true })}
    >
      external-nav-trigger
    </button>
  )
}

describe('PointsDisplayPage timers, query sync and fullscreen', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let currentFsElement: Element | null = null
  let exitFullscreenSpy: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    vi.clearAllMocks()
    useAuthStore.setState({
      token: 'tok',
      userInfo: { id: 1, role: 'admin', class_id: null },
      isLoggedIn: true,
      isAdmin: true,
      isClassTeacher: false,
      isTeacher: false,
      classId: undefined,
    })

    currentFsElement = null
    exitFullscreenSpy = vi.fn(() => {
      currentFsElement = null
      document.dispatchEvent(new Event('fullscreenchange'))
      return Promise.resolve()
    })
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => currentFsElement,
    })
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      writable: true,
      value: exitFullscreenSpy,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: vi.fn(() => Promise.resolve()),
    })

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string, config?: unknown) => {
      const params = ((config as { params?: Record<string, unknown> } | undefined)?.params ?? {}) as Record<string, unknown>
      if (url === '/points/stats') {
        return Promise.resolve({
          total_students: 40,
          active_students: 30,
          total_points_distributed: 800,
          total_points_exchanged: 300,
          top_students: [],
        }) as never
      }
      if (url === '/points/ranking') {
        const cid = params.class_id ? Number(params.class_id) : null
        const rows = cid ? rankingRows.filter((r) => r.class_name === (cid === 1 ? '初一1班' : '初一2班')) : rankingRows
        return Promise.resolve(rows) as never
      }
      if (url === '/classes') return Promise.resolve(classes) as never
      return Promise.resolve([]) as never
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
    delete (document as unknown as Record<string, unknown>).fullscreenElement
    useAuthStore.setState({
      token: '',
      userInfo: null,
      isLoggedIn: false,
      isAdmin: false,
      isClassTeacher: false,
      isTeacher: false,
      classId: undefined,
    })
  })

  it('renders projector-size ranking with limit=20, TOP 3 sidebar and stats', async () => {
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    expect(screen.getByTestId('display-ranking-table')).toBeInTheDocument()
    expect(screen.getAllByText('张三').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByTestId('top-three-list')).toHaveTextContent('张三')
    expect(screen.getByTestId('top-three-list').textContent).not.toContain('赵六')
    expect(screen.getByTestId('display-stat-students')).toHaveTextContent('40')
    expect(rankingCalls(getSpy)[0]).toEqual({ limit: 20 })
    expect((screen.getByLabelText(t('refreshIntervalLabel')) as HTMLSelectElement).value).toBe('30')
    expect(screen.getByTestId('display-clock').textContent?.length).toBeGreaterThan(0)
  })

  it('ticks clock every second without HTTP and fetches on default 30s interval', async () => {
    vi.useFakeTimers()
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    const initialCalls = getSpy.mock.calls.length
    const initialClock = screen.getByTestId('display-clock').textContent

    await act(async () => {
      vi.advanceTimersByTime(5000)
      await flushMicrotasks()
    })
    expect(getSpy.mock.calls.length).toBe(initialCalls)
    expect(screen.getByTestId('display-clock').textContent).not.toBe(initialClock)

    await act(async () => {
      vi.advanceTimersByTime(25000)
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)).toHaveLength(2)
  })

  it('clears old timer when refresh interval changes so old timer never fires again', async () => {
    vi.useFakeTimers()
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)).toHaveLength(1)

    fireEvent.change(screen.getByLabelText(t('refreshIntervalLabel')), { target: { value: '15' } })
    await act(async () => {
      await flushMicrotasks()
    })

    await act(async () => {
      vi.advanceTimersByTime(15000)
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)).toHaveLength(2)

    // Crossing the old 30s boundary must only fire the new 15s timer (no duplicate from old timer).
    await act(async () => {
      vi.advanceTimersByTime(15000)
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)).toHaveLength(3)

    await act(async () => {
      vi.advanceTimersByTime(15000)
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)).toHaveLength(4)
  })

  it('creates no timer in manual mode (interval=0) and refreshes on manual click', async () => {
    vi.useFakeTimers()
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })

    fireEvent.change(screen.getByLabelText(t('refreshIntervalLabel')), { target: { value: '0' } })
    await act(async () => {
      await flushMicrotasks()
    })
    const callsAfterSwitch = rankingCalls(getSpy).length

    await act(async () => {
      vi.advanceTimersByTime(600000)
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)).toHaveLength(callsAfterSwitch)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t('manualRefreshButton') }))
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)).toHaveLength(callsAfterSwitch + 1)
    expect(toastMock.success).toHaveBeenCalledWith(t('dataRefreshed'))
  })

  it('clears all timers on unmount so advancing time triggers zero requests', async () => {
    vi.useFakeTimers()
    const { unmount } = renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
    const callsAtUnmount = getSpy.mock.calls.length

    await act(async () => {
      vi.advanceTimersByTime(300000)
      await flushMicrotasks()
    })
    expect(getSpy.mock.calls.length).toBe(callsAtUnmount)
  })

  it('switches class without stale closure and subsequent ticks only request the new class_id', async () => {
    vi.useFakeTimers()
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)[0]).toEqual({ limit: 20 })

    fireEvent.change(screen.getByLabelText(t('classFilterLabel')), { target: { value: '2' } })
    await act(async () => {
      await flushMicrotasks()
    })
    // Drop calls made before/including switch, then verify every later auto-refresh uses class_id=2.
    const switchIndex = getSpy.mock.calls.findIndex(
      (c) => c[0] === '/points/ranking' && (c[1] as { params?: Record<string, unknown> })?.params?.class_id === 2,
    )
    expect(switchIndex).toBeGreaterThanOrEqual(0)

    await act(async () => {
      vi.advanceTimersByTime(30000)
      await flushMicrotasks()
    })
    const laterRanking = getSpy.mock.calls
      .slice(switchIndex)
      .filter((c) => c[0] === '/points/ranking')
      .map((c) => (c[1] as { params?: Record<string, unknown> }).params ?? {})
    expect(laterRanking.length).toBeGreaterThanOrEqual(2)
    for (const params of laterRanking) {
      expect(params).toEqual({ limit: 20, class_id: 2 })
    }
  })

  it('reads class_id and interval from URL query and syncs class changes back to URL', async () => {
    vi.useFakeTimers()
    renderWithProviders(
      <>
        <PointsDisplayPage />
        <LocationProbe />
      </>,
      { route: '/points-display?class_id=2&interval=15' },
    )
    await act(async () => {
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy)[0]).toEqual({ limit: 20, class_id: 2 })
    expect((screen.getByLabelText(t('refreshIntervalLabel')) as HTMLSelectElement).value).toBe('15')
    expect((screen.getByLabelText(t('classFilterLabel')) as HTMLSelectElement).value).toBe('2')

    await act(async () => {
      vi.advanceTimersByTime(15000)
      await flushMicrotasks()
    })
    const calls = rankingCalls(getSpy)
    expect(calls.at(-1)).toEqual({ limit: 20, class_id: 2 })

    fireEvent.change(screen.getByLabelText(t('classFilterLabel')), { target: { value: '1' } })
    await act(async () => {
      await flushMicrotasks()
    })
    expect(rankingCalls(getSpy).at(-1)).toEqual({ limit: 20, class_id: 1 })
    expect(screen.getByTestId('display-location').textContent).toContain('class_id=1')
    expect(screen.getByTestId('display-location').textContent).toContain('interval=15')
  })

  it('falls back to toast.warning when fullscreen request rejects', async () => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: vi.fn(() => Promise.reject(new Error('Permission denied'))),
    })
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })

    await act(async () => {
      fireEvent.click(screen.getByTestId('fullscreen-button'))
      await flushMicrotasks()
    })
    expect(toastMock.warning).toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('falls back to toast.warning when requestFullscreen is not implemented', async () => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: undefined,
    })
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })

    await act(async () => {
      fireEvent.click(screen.getByTestId('fullscreen-button'))
      await flushMicrotasks()
    })
    expect(toastMock.warning).toHaveBeenCalledWith(t('fullscreenUnsupported'))
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('toggles fullscreen, syncs button state via fullscreenchange and exits on unmount if opened by page', async () => {
    const reqMock = vi.fn(() => {
      currentFsElement = document.documentElement
      return Promise.resolve()
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: reqMock,
    })

    const { unmount } = renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    const btn = screen.getByTestId('fullscreen-button')
    expect(btn).toHaveAttribute('aria-pressed', 'false')

    await act(async () => {
      fireEvent.click(btn)
      await flushMicrotasks()
    })
    expect(reqMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushMicrotasks()
    })
    expect(screen.getByTestId('fullscreen-button')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('fullscreen-button')).toHaveTextContent(t('exitFullscreen'))

    // Second click exits fullscreen via document.exitFullscreen.
    await act(async () => {
      fireEvent.click(screen.getByTestId('fullscreen-button'))
      await flushMicrotasks()
    })
    expect(exitFullscreenSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('fullscreen-button')).toHaveAttribute('aria-pressed', 'false')

    // Re-enter and then unmount while still fullscreen -> component attempts exitFullscreen on cleanup.
    await act(async () => {
      fireEvent.click(screen.getByTestId('fullscreen-button'))
      await flushMicrotasks()
    })
    currentFsElement = document.documentElement
    unmount()
    expect(exitFullscreenSpy).toHaveBeenCalledTimes(2)
  })

  it('renders localized hint that summary cards show accessible-scope totals', async () => {
    renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    const hint = screen.getByText(t('displayStatsScopeHint'))
    expect(hint).toBeInTheDocument()
    expect(hint.textContent).not.toBe('displayStatsScopeHint')
  })

  it('resets fullscreen ownership on Esc fullscreenchange so later external fullscreen is not exited on unmount', async () => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        currentFsElement = document.documentElement
        return Promise.resolve()
      }),
    })

    const { unmount } = renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })

    await act(async () => {
      fireEvent.click(screen.getByTestId('fullscreen-button'))
      await flushMicrotasks()
    })
    expect(screen.getByTestId('fullscreen-button')).toHaveAttribute('aria-pressed', 'true')

    // Esc exit dispatches fullscreenchange with fullscreenElement = null.
    await act(async () => {
      currentFsElement = null
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushMicrotasks()
    })
    expect(screen.getByTestId('fullscreen-button')).toHaveAttribute('aria-pressed', 'false')

    // External code enters fullscreen later (not opened by page button).
    const externalEl = document.createElement('div')
    await act(async () => {
      currentFsElement = externalEl
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushMicrotasks()
    })
    unmount()
    expect(exitFullscreenSpy).not.toHaveBeenCalled()
  })

  it('resets fullscreen ownership after button exit even when no fullscreenchange fires before external fullscreen', async () => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        currentFsElement = document.documentElement
        return Promise.resolve()
      }),
    })
    const silentExit = vi.fn(() => {
      currentFsElement = null
      return Promise.resolve()
    })
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      writable: true,
      value: silentExit,
    })

    const { unmount } = renderWithProviders(<PointsDisplayPage />, { route: '/points-display' })
    await act(async () => {
      await flushMicrotasks()
    })
    await act(async () => {
      fireEvent.click(screen.getByTestId('fullscreen-button'))
      await flushMicrotasks()
    })
    await act(async () => {
      fireEvent.click(screen.getByTestId('fullscreen-button'))
      await flushMicrotasks()
    })
    expect(silentExit).toHaveBeenCalledTimes(1)

    // External element enters fullscreen afterwards without page toggle.
    await act(async () => {
      currentFsElement = document.createElement('div')
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushMicrotasks()
    })
    unmount()
    expect(silentExit).toHaveBeenCalledTimes(1)
  })

  it('syncs external URL query navigation into classId and interval state idempotently without timer loop', async () => {
    vi.useFakeTimers()
    renderWithProviders(
      <>
        <PointsDisplayPage />
        <ExternalNavButton />
        <LocationProbe />
      </>,
      { route: '/points-display?class_id=1&interval=15' },
    )
    await act(async () => {
      await flushMicrotasks()
    })
    expect((screen.getByLabelText(t('classFilterLabel')) as HTMLSelectElement).value).toBe('1')
    expect((screen.getByLabelText(t('refreshIntervalLabel')) as HTMLSelectElement).value).toBe('15')

    await act(async () => {
      fireEvent.click(screen.getByText('external-nav-trigger'))
      await flushMicrotasks()
    })

    expect((screen.getByLabelText(t('classFilterLabel')) as HTMLSelectElement).value).toBe('2')
    expect((screen.getByLabelText(t('refreshIntervalLabel')) as HTMLSelectElement).value).toBe('0')
    expect(screen.getByTestId('display-location').textContent).toBe(
      '/points-display?class_id=2&interval=0',
    )
    const class2Calls = () =>
      rankingCalls(getSpy).filter((p) => p.class_id === 2 && p.limit === 20).length
    expect(class2Calls()).toBe(1)

    await act(async () => {
      vi.advanceTimersByTime(600000)
      await flushMicrotasks()
    })
    expect(class2Calls()).toBe(1)
  })
})
