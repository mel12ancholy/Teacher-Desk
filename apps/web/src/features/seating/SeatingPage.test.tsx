import * as XLSX from 'xlsx'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import SeatingPage from './SeatingPage'
import { SEATING_SHEET_NAME, buildSeatingExportRows } from './excelSchema'

const { confirmDialogMock, downloadExcelMock, toastMock } = vi.hoisted(() => ({
  confirmDialogMock: vi.fn(),
  downloadExcelMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return {
    ...actual,
    confirmDialog: confirmDialogMock,
    toast: toastMock,
  }
})

vi.mock('@teacher-desk/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/shared')>()
  return {
    ...actual,
    downloadExcel: downloadExcelMock,
  }
})

const t = (key: string, vars?: Record<string, unknown>) =>
  String(i18n.t(`seating:${key}`, vars as Record<string, never>))

const sampleClasses = [
  { id: 1, name: '一班', grade: 1, student_count: 3, created_at: '2026-09-01T00:00:00' },
  { id: 2, name: '二班', grade: 1, student_count: 1, created_at: '2026-09-01T00:00:00' },
]

const defaultClassStudents: Record<number, { id: number; name: string }[]> = {
  1: [
    { id: 11, name: '张三' },
    { id: 12, name: '李四' },
    { id: 13, name: '王五' },
  ],
  2: [{ id: 21, name: '赵六' }],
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

interface ChartFixture {
  class_id: number
  date: string
  row_count: number
  column_count: number
  students: {
    student_id: number | null
    student_name: string
    seat_row: number | null
    seat_column: number | null
  }[]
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

function makeDt() {
  return {
    effectAllowed: '',
    dropEffect: '',
    setData: vi.fn(),
    getData: vi.fn(),
    clearData: vi.fn(),
  }
}

function seatCell(r: number, c: number): HTMLElement {
  return screen.getByTestId(`seat-cell-${r}-${c}`)
}

function poolNames(): string[] {
  const pool = screen.getByTestId('unseated-pool')
  return within(pool)
    .queryAllByRole('button')
    .map((el) => el.textContent ?? '')
}

describe('SeatingPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let deleteSpy: MockInstance<typeof apiClient.delete>
  let classesFixture: typeof sampleClasses
  let studentsFixture: Record<number, { id: number; name: string }[]>
  let todayChartFixture:
    | {
        class_id: number
        date: string
        row_count: number
        column_count: number
        students: {
          student_id: number | null
          student_name: string
          seat_row: number | null
          seat_column: number | null
        }[]
      }
    | null
  let datesFixture: string[]
  let historyFixture: Record<
    string,
    {
      class_id: number
      date: string
      row_count: number
      column_count: number
      students: {
        student_id: number | null
        student_name: string
        seat_row: number | null
        seat_column: number | null
      }[]
    }
  >
  let saveError: unknown
  let clearError: unknown
  let historyDeferredMap: Record<string, ReturnType<typeof deferred<ChartFixture>>>

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    localStorage.clear()
    await i18n.changeLanguage('zh-CN')
    seedAuth('admin', 1)
    classesFixture = [...sampleClasses]
    studentsFixture = structuredClone(defaultClassStudents)
    todayChartFixture = null
    datesFixture = ['2026-12-20', '2026-12-19']
    historyFixture = {
      '2026-12-20': {
        class_id: 1,
        date: '2026-12-20',
        row_count: 5,
        column_count: 6,
        students: [
          { student_id: 11, student_name: '张三', seat_row: 1, seat_column: 1 },
          { student_id: 12, student_name: '李四', seat_row: 2, seat_column: 2 },
          { student_id: null, student_name: '历史未排生', seat_row: null, seat_column: null },
        ],
      },
    }
    saveError = undefined
    clearError = undefined
    historyDeferredMap = {}

    confirmDialogMock.mockReset()
    confirmDialogMock.mockResolvedValue(true)
    downloadExcelMock.mockReset()
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/classes') return Promise.resolve(classesFixture as never)
      if (url === '/students') {
        const cid = Number(params.class_id ?? 0)
        const list = studentsFixture[cid] ?? []
        return Promise.resolve({ total: list.length, data: list } as never)
      }
      if (url === '/seating/dates') return Promise.resolve(datesFixture as never)
      if (url === '/seating') {
        const date = params.date as string | undefined
        if (date) {
          const pending = historyDeferredMap[date]
          if (pending) return pending.promise as never
          const found = historyFixture[date]
          if (found) return Promise.resolve(found as never)
          return Promise.reject({
            response: { status: 404, data: { detail: '该日期暂无座位表数据' } },
          })
        }
        if (todayChartFixture) return Promise.resolve(todayChartFixture as never)
        return Promise.reject({
          response: { status: 404, data: { detail: '该日期暂无座位表数据' } },
        })
      }
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)

    postSpy = vi.spyOn(apiClient, 'post').mockImplementation(((url: string, body?: unknown) => {
      if (url === '/seating/save') {
        if (saveError) return Promise.reject(saveError)
        const payload = body as {
          class_id: number
          row_count: number
          column_count: number
          students: unknown[]
        }
        return Promise.resolve({
          class_id: payload.class_id,
          date: '2026-12-29',
          row_count: payload.row_count,
          column_count: payload.column_count,
          students: payload.students,
        } as never)
      }
      return Promise.resolve({} as never)
    }) as typeof apiClient.post)

    deleteSpy = vi.spyOn(apiClient, 'delete').mockImplementation((() => {
      if (clearError) return Promise.reject(clearError)
      return Promise.resolve({ message: 'ok', deleted: 1 } as never)
    }) as typeof apiClient.delete)
  })

  afterEach(async () => {
    cleanup()
    await new Promise((resolve) => setTimeout(resolve, 10))
    vi.restoreAllMocks()
  })

  it('loads students into unseated pool on 404 today chart with 6x8 defaults and range options', async () => {
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    expect(getSpy).toHaveBeenCalledWith('/seating', { params: { class_id: 1 } })
    expect(getSpy).toHaveBeenCalledWith('/students', {
      params: { class_id: 1, page_size: 1000 },
    })
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('1')
    expect(screen.getByLabelText(t('rowCountLabel'))).toHaveValue('6')
    expect(screen.getByLabelText(t('columnCountLabel'))).toHaveValue('8')

    const rowSelect = screen.getByLabelText(t('rowCountLabel')) as HTMLSelectElement
    const colSelect = screen.getByLabelText(t('columnCountLabel')) as HTMLSelectElement
    expect(Array.from(rowSelect.options).map((o) => o.value)).toEqual([
      '4', '5', '6', '7', '8', '9', '10', '11', '12',
    ])
    expect(Array.from(colSelect.options).map((o) => o.value)).toHaveLength(13)
    expect(Array.from(colSelect.options)[0].value).toBe('4')
    expect(Array.from(colSelect.options)[12].value).toBe('16')
    expect(poolNames()).toEqual(['张三', '李四', '王五'])
    expect(screen.getByText(t('todayBanner', { today: screenToday() }))).toBeInTheDocument()
  })

  it('restores existing today chart row/column and splits seated vs unseated', async () => {
    todayChartFixture = {
      class_id: 2,
      date: '2026-12-29',
      row_count: 5,
      column_count: 7,
      students: [
        { student_id: 21, student_name: '赵六', seat_row: 4, seat_column: 5 },
        { student_id: 22, student_name: '未排乙', seat_row: null, seat_column: null },
      ],
    }
    classesFixture = [sampleClasses[1], sampleClasses[0]]
    seedAuth('class_teacher', 2)
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('赵六')
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('2')
    expect(screen.getByLabelText(t('rowCountLabel'))).toHaveValue('5')
    expect(screen.getByLabelText(t('columnCountLabel'))).toHaveValue('7')
    expect(seatCell(4, 5)).toHaveTextContent('赵六')
    expect(poolNames()).toEqual(['未排乙'])
  })

  it('falls back to first class when own classId is not in accessible classes', async () => {
    seedAuth('teacher', 99)
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('1')
  })

  it('shows localized no-classes warning and disables writes when classes list is empty', async () => {
    classesFixture = []
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText(t('noClassesAvailable'))
    expect(screen.getByRole('button', { name: t('saveButton') })).toBeDisabled()
    expect(screen.getByRole('button', { name: t('randomButton') })).toBeDisabled()
    expect(screen.getByRole('button', { name: t('clearButton') })).toBeDisabled()
    expect(getSpy.mock.calls.some(([url]) => url === '/seating')).toBe(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('drags pool student into empty seat via HTML5 DnD with dataTransfer payload', async () => {
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    const dt = makeDt()
    const chip = screen.getByRole('button', { name: '张三' })
    expect(chip).toHaveAttribute('draggable', 'true')
    fireEvent.dragStart(chip, { dataTransfer: dt })
    expect(dt.setData).toHaveBeenCalledWith('text/plain', expect.any(String))
    expect(dt.effectAllowed).toBe('move')

    const target = seatCell(2, 3)
    expect(fireEvent.dragOver(target, { dataTransfer: dt })).toBe(false)
    fireEvent.drop(target, { dataTransfer: dt })

    expect(target).toHaveTextContent('张三')
    expect(poolNames()).toEqual(['李四', '王五'])
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('replaces occupied seat when dragging from pool, swapping seat students on seat-to-seat', async () => {
    todayChartFixture = {
      class_id: 1,
      date: '2026-12-29',
      row_count: 6,
      column_count: 8,
      students: [
        { student_id: 11, student_name: '张三', seat_row: 1, seat_column: 1 },
        { student_id: 12, student_name: '李四', seat_row: 2, seat_column: 2 },
        { student_id: 13, student_name: '王五', seat_row: null, seat_column: null },
      ],
    }
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await waitFor(() => expect(seatCell(1, 1)).toHaveTextContent('张三'))

    // Pool 王五 onto occupied seat 2-2 -> 李四 displaced to pool.
    const dt1 = makeDt()
    fireEvent.dragStart(screen.getByRole('button', { name: '王五' }), { dataTransfer: dt1 })
    fireEvent.drop(seatCell(2, 2), { dataTransfer: dt1 })
    expect(seatCell(2, 2)).toHaveTextContent('王五')
    expect(poolNames()).toEqual(['李四'])

    // Seat 1-1 (张三) to seat 2-2 (王五) -> swap.
    const dt2 = makeDt()
    fireEvent.dragStart(seatCell(1, 1), { dataTransfer: dt2 })
    fireEvent.drop(seatCell(2, 2), { dataTransfer: dt2 })
    expect(seatCell(1, 1)).toHaveTextContent('王五')
    expect(seatCell(2, 2)).toHaveTextContent('张三')
  })

  it('drops seat student back onto unseated pool to unseat', async () => {
    todayChartFixture = {
      class_id: 1,
      date: '2026-12-29',
      row_count: 6,
      column_count: 8,
      students: [{ student_id: 11, student_name: '张三', seat_row: 1, seat_column: 1 }],
    }
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await waitFor(() => expect(seatCell(1, 1)).toHaveTextContent('张三'))

    const dt = makeDt()
    fireEvent.dragStart(seatCell(1, 1), { dataTransfer: dt })
    const pool = screen.getByTestId('unseated-pool')
    expect(fireEvent.dragOver(pool, { dataTransfer: dt })).toBe(false)
    fireEvent.drop(pool, { dataTransfer: dt })
    expect(seatCell(1, 1)).not.toHaveTextContent('张三')
    expect(poolNames()).toContain('张三')
  })

  it('supports click-to-select then click-seat placement and explicit move-to-pool button', async () => {
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('button', { name: '张三' }))
    fireEvent.click(seatCell(3, 2))
    expect(seatCell(3, 2)).toHaveTextContent('张三')
    expect(poolNames()).toEqual(['李四', '王五'])

    // Select seated 张三 and move back via move-to-pool button.
    fireEvent.click(seatCell(3, 2))
    const moveBtn = screen.getByRole('button', { name: t('moveToUnseatedButton') })
    fireEvent.click(moveBtn)
    expect(seatCell(3, 2)).not.toHaveTextContent('张三')
    expect(poolNames()).toContain('张三')
  })

  it('resizes rows and columns moving overflow students to pool and ignoring out-of-range', async () => {
    todayChartFixture = {
      class_id: 1,
      date: '2026-12-29',
      row_count: 6,
      column_count: 8,
      students: [
        { student_id: 11, student_name: '张三', seat_row: 2, seat_column: 2 },
        { student_id: 12, student_name: '李四', seat_row: 5, seat_column: 2 },
      ],
    }
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await waitFor(() => expect(seatCell(5, 2)).toHaveTextContent('李四'))

    fireEvent.change(screen.getByLabelText(t('rowCountLabel')), { target: { value: '4' } })
    expect(seatCell(2, 2)).toHaveTextContent('张三')
    expect(poolNames()).toEqual(['李四'])
    expect(screen.getByText(t('resizeMovedToUnseated', { count: 1 }))).toBeInTheDocument()

    // Out-of-range option injection attempt is ignored (value stays 4).
    fireEvent.change(screen.getByLabelText(t('rowCountLabel')), { target: { value: '99' } })
    expect(screen.getByLabelText(t('rowCountLabel'))).toHaveValue('4')
  })

  it('randomizes all students into seats with reminder toast, and blocks when seats insufficient', async () => {
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('button', { name: t('randomButton') }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith(t('randomDone')))
    expect(poolNames()).toEqual([])
    expect(postSpy).not.toHaveBeenCalled()

    // Now make seats insufficient: unseat all via pool? Instead use 20 students class and 4x4 grid.
    studentsFixture[1] = Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, name: `生${i + 1}` }))
    todayChartFixture = null
    studentsFixture[2] = studentsFixture[1]
    fireEvent.change(screen.getByLabelText(t('classLabel')), { target: { value: '2' } })
    await screen.findByText('生1')
    fireEvent.change(screen.getByLabelText(t('rowCountLabel')), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(t('columnCountLabel')), { target: { value: '4' } })
    toastMock.warning.mockClear()
    fireEvent.click(screen.getByRole('button', { name: t('randomButton') }))
    expect(toastMock.warning).toHaveBeenCalledWith(
      t('randomNotEnoughSeats', { total: 20, seats: 16 }),
    )
    expect(poolNames()).toHaveLength(20)
  })

  it('saves seated + unseated payload, refreshes history dates, and blocks empty save', async () => {
    const datesBefore = datesFixture.length
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    fireEvent.dragStart(screen.getByRole('button', { name: '张三' }), { dataTransfer: makeDt() })
    fireEvent.drop(seatCell(1, 2), { dataTransfer: makeDt() })

    const datesCallsBefore = getSpy.mock.calls.filter(([u]) => u === '/seating/dates').length
    fireEvent.click(screen.getByRole('button', { name: t('saveButton') }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect(postSpy).toHaveBeenCalledWith('/seating/save', {
      class_id: 1,
      row_count: 6,
      column_count: 8,
      students: [
        { student_id: 11, student_name: '张三', seat_row: 1, seat_column: 2 },
        { student_id: 12, student_name: '李四', seat_row: null, seat_column: null },
        { student_id: 13, student_name: '王五', seat_row: null, seat_column: null },
      ],
    })
    expect(toastMock.success).toHaveBeenCalledWith(t('saveSuccess'))
    await waitFor(() =>
      expect(getSpy.mock.calls.filter(([u]) => u === '/seating/dates').length).toBe(
        datesCallsBefore + 1,
      ),
    )
    expect(datesBefore).toBeGreaterThan(0)
  })

  it('warns and skips POST when saving with zero students', async () => {
    studentsFixture[1] = []
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText(t('unseatedEmpty'))
    fireEvent.click(screen.getByRole('button', { name: t('saveButton') }))
    expect(toastMock.warning).toHaveBeenCalledWith(t('saveEmptyStudents'))
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('confirms clear via confirmDialog and empties both seated and pool like legacy', async () => {
    todayChartFixture = {
      class_id: 1,
      date: '2026-12-29',
      row_count: 6,
      column_count: 8,
      students: [
        { student_id: 11, student_name: '张三', seat_row: 1, seat_column: 1 },
        { student_id: 12, student_name: '李四', seat_row: null, seat_column: null },
      ],
    }
    confirmDialogMock.mockResolvedValueOnce(false)
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await waitFor(() => expect(seatCell(1, 1)).toHaveTextContent('张三'))

    fireEvent.click(screen.getByRole('button', { name: t('clearButton') }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(deleteSpy).not.toHaveBeenCalled()

    confirmDialogMock.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByRole('button', { name: t('clearButton') }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/seating', { params: { class_id: 1 } }))
    await waitFor(() => expect(poolNames()).toEqual([]))
    expect(seatCell(1, 1)).not.toHaveTextContent('张三')
    expect(toastMock.success).toHaveBeenCalledWith(t('clearSuccess'))
    const lastConfirm = confirmDialogMock.mock.calls[0][0]
    expect(lastConfirm.title).toBe(t('clearConfirmTitle'))
    expect(lastConfirm.danger).toBe(true)
  })

  it('switches to history read-only view disabling all writes and draggables, then returns preserving today draft', async () => {
    todayChartFixture = {
      class_id: 1,
      date: '2026-12-29',
      row_count: 6,
      column_count: 8,
      students: [
        { student_id: 11, student_name: '张三', seat_row: 1, seat_column: 1 },
        { student_id: 12, student_name: '李四', seat_row: null, seat_column: null },
      ],
    }
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await waitFor(() => expect(seatCell(1, 1)).toHaveTextContent('张三'))

    // Make an unsaved today edit first.
    fireEvent.dragStart(seatCell(1, 1), { dataTransfer: makeDt() })
    fireEvent.drop(seatCell(3, 3), { dataTransfer: makeDt() })
    expect(seatCell(3, 3)).toHaveTextContent('张三')

    fireEvent.change(screen.getByLabelText(t('historyLabel')), {
      target: { value: '2026-12-20' },
    })
    await screen.findByText(t('historyReadonlyBanner', { date: '2026-12-20' }))

    for (const label of [
      t('randomButton'),
      t('saveButton'),
      t('importButton'),
      t('exportButton'),
      t('clearButton'),
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeDisabled()
    }
    for (const label of [t('classLabel'), t('rowCountLabel'), t('columnCountLabel')]) {
      expect(screen.getByLabelText(label)).toBeDisabled()
    }

    // Historical matrix shown (5x6) and all cells/chips non-draggable.
    expect(screen.getByText(t('matrixTitle', { rows: 5, cols: 6 }))).toBeInTheDocument()
    expect(seatCell(1, 1)).toHaveTextContent('张三')
    expect(seatCell(1, 1)).toHaveAttribute('draggable', 'false')
    expect(seatCell(3, 3)).toHaveAttribute('draggable', 'false')
    for (const chip of within(screen.getByTestId('unseated-pool')).getAllByRole('button')) {
      expect(chip).toHaveAttribute('draggable', 'false')
    }
    expect(poolNames()).toEqual(['历史未排生'])

    // Attempt drag/drop and click-to-place in history mode must not mutate state or write HTTP.
    const dt = makeDt()
    fireEvent.dragStart(seatCell(1, 1), { dataTransfer: dt })
    expect(dt.setData).not.toHaveBeenCalled()
    fireEvent.drop(seatCell(4, 4), { dataTransfer: dt })
    fireEvent.click(seatCell(1, 1))
    fireEvent.click(seatCell(4, 4))
    fireEvent.click(screen.getByRole('button', { name: t('saveButton') }))
    fireEvent.click(screen.getByRole('button', { name: t('clearButton') }))
    fireEvent.click(screen.getByRole('button', { name: t('randomButton') }))

    expect(seatCell(1, 1)).toHaveTextContent('张三')
    expect(seatCell(4, 4)).not.toHaveTextContent('张三')
    expect(postSpy).not.toHaveBeenCalled()
    expect(deleteSpy).not.toHaveBeenCalled()
    expect(toastMock.success).not.toHaveBeenCalled()

    // Back to today restores today's unsaved draft (张三 at 3-3) and enables editing again.
    fireEvent.click(screen.getByRole('button', { name: t('backToToday') }))
    expect(screen.getByText(t('todayBanner', { today: screenToday() }))).toBeInTheDocument()
    expect(seatCell(3, 3)).toHaveTextContent('张三')
    expect(screen.getByRole('button', { name: t('saveButton') })).toBeEnabled()
    expect(screen.getByRole('button', { name: t('clearButton') })).toBeEnabled()
  })

  it('handles missing history date gracefully with inline info and resets selection without toast.error', async () => {
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    fireEvent.change(screen.getByLabelText(t('historyLabel')), {
      target: { value: '2026-12-19' },
    })
    await screen.findByText(t('historyNotFound'))
    expect(screen.getByLabelText(t('historyLabel'))).toHaveValue('')
    expect(screen.getByRole('button', { name: t('saveButton') })).toBeEnabled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('exports AOA with date filename via downloadExcel and blocks export button in history', async () => {
    todayChartFixture = {
      class_id: 1,
      date: '2026-12-29',
      row_count: 4,
      column_count: 5,
      students: [{ student_id: 11, student_name: '张三', seat_row: 2, seat_column: 3 }],
    }
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await waitFor(() => expect(seatCell(2, 3)).toHaveTextContent('张三'))
    fireEvent.click(screen.getByRole('button', { name: t('exportButton') }))
    expect(downloadExcelMock).toHaveBeenCalledTimes(1)
    const [rows, filename, sheet] = downloadExcelMock.mock.calls[0]
    expect(rows).toEqual(
      buildSeatingExportRows({
        rowCount: 4,
        columnCount: 5,
        seated: [{ student_id: 11, student_name: '张三', seat_row: 2, seat_column: 3 }],
      }),
    )
    expect(filename).toMatch(/^座位表_\d{4}-\d{2}-\d{2}\.xlsx$/)
    expect(sheet).toBe(SEATING_SHEET_NAME)
    expect(toastMock.success).toHaveBeenCalledWith(t('exportSuccess'))

    // Switch into history read-only mode: export button is disabled and cannot trigger download.
    fireEvent.change(screen.getByLabelText(t('historyLabel')), {
      target: { value: '2026-12-20' },
    })
    await screen.findByText(t('historyReadonlyBanner', { date: '2026-12-20' }))
    const exportBtnInHistory = screen.getByRole('button', { name: t('exportButton') })
    expect(exportBtnInHistory).toBeDisabled()
    fireEvent.click(exportBtnInHistory)
    expect(downloadExcelMock).toHaveBeenCalledTimes(1)
  })

  it('forbids import while seat plan non-empty and restores grid from xlsx when empty without auto-saving', async () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    const importBtn = screen.getByRole('button', { name: t('importButton') })
    expect(importBtn).toBeDisabled()
    fireEvent.click(importBtn)
    expect(clickSpy).not.toHaveBeenCalled()

    // Clear -> pool & seats empty -> import enabled.
    fireEvent.click(screen.getByRole('button', { name: t('clearButton') }))
    await screen.findByText(t('unseatedEmpty'))
    const enabledImportBtn = screen.getByRole('button', { name: t('importButton') })
    expect(enabledImportBtn).toBeEnabled()
    fireEvent.click(enabledImportBtn)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    clickSpy.mockRestore()

    const importAoa = buildSeatingExportRows({
      rowCount: 7,
      columnCount: 5,
      seated: [
        { student_id: null, student_name: '张三', seat_row: 2, seat_column: 2 },
        { student_id: null, student_name: '外班生', seat_row: 7, seat_column: 5 },
      ],
    })
    const ws = XLSX.utils.aoa_to_sheet(importAoa)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, SEATING_SHEET_NAME)
    const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    const file = new File([bytes], 'seat.xlsx')

    fireEvent.change(screen.getByTestId('seating-file-input'), {
      target: { files: [file] },
    })
    await screen.findByText(t('importSaveReminder'))
    expect(screen.getByLabelText(t('rowCountLabel'))).toHaveValue('7')
    expect(screen.getByLabelText(t('columnCountLabel'))).toHaveValue('5')
    expect(seatCell(2, 2)).toHaveTextContent('张三')
    expect(seatCell(7, 5)).toHaveTextContent('外班生')
    // Local-only until user saves.
    expect(postSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: t('saveButton') }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    const body = postSpy.mock.calls[0][1] as {
      row_count: number
      students: { student_name: string; student_id: number | null; seat_row: number | null }[]
    }
    expect(body.row_count).toBe(7)
    expect(body.students).toContainEqual({
      student_id: 11,
      student_name: '张三',
      seat_row: 2,
      seat_column: 2,
    })
    expect(body.students).toContainEqual({
      student_id: null,
      student_name: '外班生',
      seat_row: 7,
      seat_column: 5,
    })
  })

  it('shows import simple list into pool and surfaces parse errors via warning without toast.error', async () => {
    studentsFixture[1] = []
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText(t('unseatedEmpty'))

    // Empty sheet -> parse error warning.
    const emptyWb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(emptyWb, XLSX.utils.aoa_to_sheet([]), 'S')
    const emptyBytes = XLSX.write(emptyWb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    fireEvent.change(screen.getByTestId('seating-file-input'), {
      target: { files: [new File([emptyBytes], 'empty.xlsx')] },
    })
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledWith(t('importErrorEmptyFile')))

    // Simple name list.
    const listWb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      listWb,
      XLSX.utils.aoa_to_sheet([['姓名'], ['新生甲'], ['新生甲'], ['新生乙']]),
      'S',
    )
    const listBytes = XLSX.write(listWb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    fireEvent.change(screen.getByTestId('seating-file-input'), {
      target: { files: [new File([listBytes], 'list.xlsx')] },
    })
    await waitFor(() => expect(poolNames()).toEqual(['新生甲', '新生乙']))
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows backend 400 detail inline on save failure without duplicate toast.error', async () => {
    saveError = { response: { status: 400, data: { detail: '座位 1-2 被多个学生占用' } } }
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('button', { name: t('saveButton') }))
    await screen.findByText('座位 1-2 被多个学生占用')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('falls back to localized message on network errors instead of raw Network Error', async () => {
    saveError = new Error('Network Error')
    clearError = new Error('Network Error')
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('button', { name: t('saveButton') }))
    await screen.findByText(t('saveFailed'))
    expect(screen.queryByText(/Network Error/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: t('clearButton') }))
    await waitFor(() => expect(screen.getByText(t('clearFailed'))).toBeInTheDocument())
    expect(screen.queryByText(/Network Error/)).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('ignores late history D1 resolve after clearing history dropdown back to today', async () => {
    todayChartFixture = {
      class_id: 1,
      date: '2026-12-29',
      row_count: 6,
      column_count: 8,
      students: [{ student_id: 11, student_name: '张三', seat_row: 2, seat_column: 2 }],
    }
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await waitFor(() => expect(seatCell(2, 2)).toHaveTextContent('张三'))

    const defD1 = deferred<ChartFixture>()
    historyDeferredMap['2026-12-20'] = defD1

    const historySelect = screen.getByLabelText(t('historyLabel'))
    fireEvent.change(historySelect, { target: { value: '2026-12-20' } })
    expect(historySelect).toHaveValue('2026-12-20')
    expect(screen.getByText(t('todayBanner', { today: screenToday() }))).toBeInTheDocument()

    // Clear history selection (backToToday path) before D1 responds.
    fireEvent.change(historySelect, { target: { value: '' } })
    expect(historySelect).toHaveValue('')

    await act(async () => {
      defD1.resolve(historyFixture['2026-12-20'])
      await defD1.promise
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(screen.getByLabelText(t('historyLabel'))).toHaveValue('')
    expect(screen.getByText(t('todayBanner', { today: screenToday() }))).toBeInTheDocument()
    expect(screen.queryByText(t('historyReadonlyBanner', { date: '2026-12-20' }))).not.toBeInTheDocument()
    expect(seatCell(2, 2)).toHaveTextContent('张三')
    expect(seatCell(2, 2)).toHaveAttribute('draggable', 'true')
    expect(screen.getByRole('button', { name: t('saveButton') })).toBeEnabled()
    expect(screen.getByRole('button', { name: t('exportButton') })).toBeEnabled()
  })

  it('ignores late history D1 resolve after switching class while D1 is still pending', async () => {
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')

    const defD1 = deferred<ChartFixture>()
    historyDeferredMap['2026-12-20'] = defD1

    fireEvent.change(screen.getByLabelText(t('historyLabel')), {
      target: { value: '2026-12-20' },
    })
    fireEvent.change(screen.getByLabelText(t('classLabel')), { target: { value: '2' } })
    await screen.findByText('赵六')
    await waitFor(() => expect(screen.getByLabelText(t('classLabel'))).toHaveValue('2'))

    await act(async () => {
      defD1.resolve(historyFixture['2026-12-20'])
      await defD1.promise
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('2')
    expect(screen.getByLabelText(t('historyLabel'))).toHaveValue('')
    expect(screen.getByText(t('todayBanner', { today: screenToday() }))).toBeInTheDocument()
    expect(screen.queryByText(t('historyReadonlyBanner', { date: '2026-12-20' }))).not.toBeInTheDocument()
    expect(poolNames()).toEqual(['赵六'])
    expect(screen.getByRole('button', { name: t('saveButton') })).toBeEnabled()
  })

  it('ignores late history D1 rejection after returning to today so stale error is not shown', async () => {
    renderWithProviders(<SeatingPage />, { route: '/seating' })
    await screen.findByText('张三')

    const defD1 = deferred<ChartFixture>()
    historyDeferredMap['2026-12-19'] = defD1

    fireEvent.change(screen.getByLabelText(t('historyLabel')), {
      target: { value: '2026-12-19' },
    })
    fireEvent.change(screen.getByLabelText(t('historyLabel')), { target: { value: '' } })

    await act(async () => {
      defD1.reject({ response: { status: 404, data: { detail: '该日期暂无座位表数据' } } })
      await defD1.promise.catch(() => undefined)
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(screen.getByLabelText(t('historyLabel'))).toHaveValue('')
    expect(screen.getByText(t('todayBanner', { today: screenToday() }))).toBeInTheDocument()
    expect(screen.queryByText(t('historyNotFound'))).not.toBeInTheDocument()
    expect(screen.queryByText(t('errorTitle'))).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('saveButton') })).toBeEnabled()
  })
})

function screenToday(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
