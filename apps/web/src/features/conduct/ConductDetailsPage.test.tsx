import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import ConductDetailsPage from './ConductDetailsPage'
import ConductScoresPage from './ConductScoresPage'
import ConductDetailFormDialog from './components/ConductDetailFormDialog'
import type { ConductDetail } from './types'

const { confirmDialogMock, toastMock } = vi.hoisted(() => ({
  confirmDialogMock: vi.fn(),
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

const t = (key: string, vars?: Record<string, unknown>) =>
  String(i18n.t(`conduct:${key}`, vars as Record<string, never>))

const sampleClasses = [
  { id: 1, name: '一班', grade: 1, student_count: 2, created_at: '2026-09-01T00:00:00' },
  { id: 2, name: '二班', grade: 1, student_count: 1, created_at: '2026-09-01T00:00:00' },
]
const sampleSemesters = [
  { id: 3, name: '2026-1', year: 2026, is_active: true, created_at: '2026-09-01T00:00:00' },
  { id: 2, name: '2025-2', year: 2025, is_active: true, created_at: '2025-09-01T00:00:00' },
]
const allStudents = [
  { id: 11, name: '张三', class_id: 1 },
  { id: 12, name: '李四', class_id: 1 },
  { id: 21, name: '王五', class_id: 2 },
]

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

function detailRowByRemark(remark: string): HTMLElement {
  const el = screen.getByText(remark)
  const tr = el.closest('tr')
  if (!tr) throw new Error(`Row not found for ${remark}`)
  return tr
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

describe('ConductDetailsPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>
  let detailsStore: ConductDetail[]
  let nextId: number
  let summaryRequests: Record<string, unknown>[]
  let detailRequests: Record<string, unknown>[]
  let createError: unknown
  let detailsGetError: unknown
  let fixedSummaryTotal: number | null
  let summaryTotalMap: Record<number, number> | null

  function currentSummaryTotal(studentId: number, termId: number): number {
    if (summaryTotalMap && studentId in summaryTotalMap) return summaryTotalMap[studentId]
    if (fixedSummaryTotal !== null) return fixedSummaryTotal
    return detailsStore
      .filter((d) => d.student_id === studentId && d.term_id === termId)
      .reduce((acc, d) => acc + d.score, 0)
  }

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    localStorage.clear()
    await i18n.changeLanguage('zh-CN')
    seedAuth('class_teacher', 1)
    detailsStore = [
      {
        id: 1,
        student_id: 11,
        student_name: '张三',
        term_id: 3,
        score: 5,
        remark: '积极发言',
        record_time: '2026-12-20T08:00:00',
        created_at: '2026-12-20T08:00:00',
        updated_at: '2026-12-20T08:00:00',
      },
      {
        id: 2,
        student_id: 11,
        student_name: '张三',
        term_id: 3,
        score: -2,
        remark: '迟到',
        record_time: '2026-12-21T08:30:00',
        created_at: '2026-12-21T08:30:00',
        updated_at: '2026-12-21T08:30:00',
      },
      {
        id: 3,
        student_id: 12,
        student_name: '李四',
        term_id: 3,
        score: 7,
        remark: '助人为乐',
        record_time: '2026-12-22T09:00:00',
        created_at: '2026-12-22T09:00:00',
        updated_at: '2026-12-22T09:00:00',
      },
    ]
    nextId = 100
    summaryRequests = []
    detailRequests = []
    createError = undefined
    detailsGetError = undefined
    fixedSummaryTotal = null
    summaryTotalMap = null

    confirmDialogMock.mockReset()
    confirmDialogMock.mockResolvedValue(true)
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/classes') return Promise.resolve(sampleClasses as never)
      if (url === '/semesters') return Promise.resolve(sampleSemesters as never)
      if (url === '/students') {
        const cid = params.class_id != null ? Number(params.class_id) : null
        const list = cid != null ? allStudents.filter((s) => s.class_id === cid) : allStudents
        return Promise.resolve({ total: list.length, data: list } as never)
      }
      if (url === '/conduct/summary') {
        summaryRequests.push({ ...params })
        const termId = Number(params.term_id)
        const cid = params.class_id != null ? Number(params.class_id) : null
        const pool = cid != null ? allStudents.filter((s) => s.class_id === cid) : allStudents
        const rows = pool.map((s) => ({
          student_id: s.id,
          student_name: s.name,
          term_id: termId,
          total_score: currentSummaryTotal(s.id, termId),
        }))
        return Promise.resolve(rows as never)
      }
      if (url === '/conduct/details') {
        detailRequests.push({ ...params })
        if (detailsGetError) {
          const err = detailsGetError
          detailsGetError = undefined
          return Promise.reject(err)
        }
        const termId = Number(params.term_id)
        const cid = params.class_id != null ? Number(params.class_id) : null
        const sid = params.student_id != null ? Number(params.student_id) : null
        const order = params.order === 'asc' ? 'asc' : 'desc'
        const rows = detailsStore
          .filter((d) => d.term_id === termId)
          .filter((d) => {
            const stu = allStudents.find((s) => s.id === d.student_id)
            if (cid != null && stu?.class_id !== cid) return false
            if (sid != null && d.student_id !== sid) return false
            return true
          })
          .sort((a, b) =>
            order === 'desc'
              ? b.record_time.localeCompare(a.record_time)
              : a.record_time.localeCompare(b.record_time),
          )
        return Promise.resolve(rows as never)
      }
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)

    postSpy = vi.spyOn(apiClient, 'post').mockImplementation(((url: string, body?: unknown) => {
      if (url !== '/conduct/details') return Promise.resolve({} as never)
      if (createError) return Promise.reject(createError)
      const b = body as { student_id: number; term_id: number; score: number; remark?: string; record_time?: string }
      const stu = allStudents.find((s) => s.id === b.student_id)
      const created: ConductDetail = {
        id: nextId++,
        student_id: b.student_id,
        student_name: stu?.name ?? '',
        term_id: b.term_id,
        score: b.score,
        remark: b.remark ?? null,
        record_time: b.record_time ?? '2026-12-29T00:00:00',
        created_at: '2026-12-29T00:00:00',
        updated_at: '2026-12-29T00:00:00',
      }
      detailsStore.push(created)
      return Promise.resolve(created as never)
    }) as typeof apiClient.post)

    putSpy = vi.spyOn(apiClient, 'put').mockImplementation(((url: string, body?: unknown) => {
      const id = Number(url.split('/').pop())
      const idx = detailsStore.findIndex((d) => d.id === id)
      const b = body as { score?: number; remark?: string; record_time?: string }
      if (idx === -1) return Promise.reject(new Error('not found'))
      detailsStore[idx] = {
        ...detailsStore[idx],
        ...(b.score !== undefined ? { score: b.score } : {}),
        ...(b.remark !== undefined ? { remark: b.remark } : {}),
        ...(b.record_time !== undefined ? { record_time: b.record_time } : {}),
      }
      return Promise.resolve(detailsStore[idx] as never)
    }) as typeof apiClient.put)

    deleteSpy = vi.spyOn(apiClient, 'delete').mockImplementation(((url: string) => {
      const id = Number(url.split('/').pop())
      detailsStore = detailsStore.filter((d) => d.id !== id)
      return Promise.resolve({ message: 'ok' } as never)
    }) as typeof apiClient.delete)
  })

  afterEach(async () => {
    cleanup()
    await new Promise((resolve) => setTimeout(resolve, 10))
    vi.restoreAllMocks()
  })

  function renderDetails(route: string) {
    return renderWithProviders(
      <Routes>
        <Route path="/conduct-details" element={<><LocationProbe /><ConductDetailsPage /></>} />
        <Route path="/conduct-scores" element={<><LocationProbe /><ConductScoresPage /></>} />
      </Routes>,
      { route },
    )
  }

  it('echoes class/term/student/order context from URL query and calls detail + summary endpoints', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11&order=desc')
    await screen.findByText('积极发言')
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('1')
    expect(screen.getByLabelText(t('termLabel'))).toHaveValue('3')
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('11')
    expect(screen.getByLabelText(t('timeOrderLabel'))).toHaveValue('desc')

    expect(detailRequests[0]).toEqual({
      term_id: 3,
      class_id: 1,
      student_id: 11,
      order: 'desc',
    })
    expect(screen.getByText('迟到')).toBeInTheDocument()
    expect(screen.queryByText('助人为乐')).not.toBeInTheDocument()
    expect(screen.getByTestId('student-total-score')).toHaveTextContent('3')
  })

  it('displays backend total_score verbatim rather than summing details on the client', async () => {
    fixedSummaryTotal = 42
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('42'))
    // Details sum is 5 + (-2) = 3; UI must not overwrite backend value 42 with client sum 3.
    expect(screen.getByTestId('student-total-score')).toHaveTextContent('42')
  })

  it('reads semester alias and clears student_id not belonging to selected class students', async () => {
    renderDetails('/conduct-details?class_id=1&semester=3&student_id=21&order=asc')
    await waitFor(() => {
      const req = detailRequests.at(-1)
      expect(req).toBeDefined()
      expect(req!.term_id).toBe(3)
      expect('student_id' in req!).toBe(false)
    })
    expect(screen.getByLabelText(t('termLabel'))).toHaveValue('3')
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('')
  })

  it('refetches details and syncs URL when filters change, and 查询 button re-queries', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    const before = detailRequests.length

    fireEvent.change(screen.getByLabelText(t('studentLabel')), { target: { value: '12' } })
    await waitFor(() => expect(detailRequests.length).toBeGreaterThan(before))
    expect(detailRequests.at(-1)).toMatchObject({ student_id: 12, class_id: 1, term_id: 3 })
    await screen.findByText('助人为乐')

    fireEvent.change(screen.getByLabelText(t('timeOrderLabel')), { target: { value: 'asc' } })
    await waitFor(() => expect(detailRequests.at(-1)).toMatchObject({ order: 'asc', student_id: 12 }))
    expect(screen.getByTestId('location').textContent).toContain('student_id=12')
    expect(screen.getByTestId('location').textContent).toContain('order=asc')

    const beforeQueryClick = detailRequests.length
    fireEvent.click(screen.getByRole('button', { name: t('queryButton') }))
    await waitFor(() => expect(detailRequests.length).toBe(beforeQueryClick + 1))
  })

  it('navigates back to summary preserving class_id and term_id', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    fireEvent.click(screen.getByRole('button', { name: t('backToSummary') }))
    await waitFor(() => {
      const loc = screen.getByTestId('location').textContent ?? ''
      expect(loc.startsWith('/conduct-scores')).toBe(true)
      const sp = new URLSearchParams(loc.split('?')[1] ?? '')
      expect(sp.get('class_id')).toBe('1')
      expect(sp.get('term_id')).toBe('3')
    })
  })

  it('creates a positive detail with exact payload and refreshes BOTH details and summary total', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    const summaryCallsBefore = summaryRequests.length
    const detailsCallsBefore = detailRequests.length

    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    // Score type helper: switch to deduction then back or type positive score directly.
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '4' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-23T10:15' },
    })
    fireEvent.change(within(dialog).getByLabelText(t('remarkColumn')), {
      target: { value: '作业优秀' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect(postSpy).toHaveBeenCalledWith('/conduct/details', {
      student_id: 11,
      term_id: 3,
      score: 4,
      remark: '作业优秀',
      record_time: '2026-12-23T10:15:00',
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith(t('createSuccess'))
    await screen.findByText('作业优秀')
    await waitFor(() => expect(summaryRequests.length).toBeGreaterThan(summaryCallsBefore))
    await waitFor(() => expect(detailRequests.length).toBeGreaterThan(detailsCallsBefore))
    // Total becomes 3 + 4 = 7 from backend summary.
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('7'))
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('supports 加分/减分 radio sign helper producing negative score payload', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '3' } })
    fireEvent.click(within(dialog).getByRole('radio', { name: t('scoreTypeDeduct') }))
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-23T11:00' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    const body = postSpy.mock.calls[0][1] as { score: number }
    expect(body.score).toBe(-3)
  })

  it('validates score integer/required, time required and remark length client-side before POST', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })

    // Default score is 0; clear it -> required error.
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    expect(within(dialog).getByText(t('errorScoreRequired'))).toBeInTheDocument()
    expect(within(dialog).getByText(t('errorTimeRequired'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '2.5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    expect(within(dialog).getByText(t('errorScoreInteger'))).toBeInTheDocument()

    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-23T10:00' },
    })
    fireEvent.change(within(dialog).getByLabelText(t('remarkColumn')), {
      target: { value: '长'.repeat(201) },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    expect(within(dialog).getByText(t('errorRemarkTooLong'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('allows choosing a student in create dialog when filtering all students and requires selection', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3')
    await screen.findByText('积极发言')
    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })

    const studentSelect = within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(studentSelect.disabled).toBe(false)
    fireEvent.change(studentSelect, { target: { value: '' } })
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '6' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-24T12:00' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    expect(within(dialog).getByText(t('errorStudentRequired'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    fireEvent.change(studentSelect, { target: { value: '12' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect((postSpy.mock.calls[0][1] as { student_id: number }).student_id).toBe(12)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('edits detail via PUT with exact update payload and refreshes summary and details', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    const summaryCallsBefore = summaryRequests.length

    const row = detailRowByRemark('迟到')
    fireEvent.click(within(row).getByRole('button', { name: t('editButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('editDialogTitle') })
    const editStudentSelect = within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(editStudentSelect.disabled).toBe(true)
    expect(editStudentSelect).toHaveValue('11')
    expect((within(dialog).getByLabelText(t('remarkColumn')) as HTMLTextAreaElement).maxLength).toBe(200)
    expect(within(dialog).getByRole('spinbutton')).toHaveValue('-2')
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '-6' } })
    fireEvent.change(within(dialog).getByLabelText(t('remarkColumn')), {
      target: { value: '迟到改' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    await waitFor(() => expect(putSpy).toHaveBeenCalledTimes(1))
    expect(putSpy.mock.calls[0][0]).toBe('/conduct/details/2')
    expect(putSpy.mock.calls[0][1]).toEqual({
      score: -6,
      remark: '迟到改',
      record_time: '2026-12-21T08:30:00',
    })
    await screen.findByText('迟到改')
    await waitFor(() => expect(summaryRequests.length).toBeGreaterThan(summaryCallsBefore))
    // New total: 5 + (-6) = -1.
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('-1'))
    expect(toastMock.success).toHaveBeenCalledWith(t('updateSuccess'))
  })

  it('confirms non-last delete with legacy message and refreshes details + summary', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    const summaryCallsBefore = summaryRequests.length

    confirmDialogMock.mockResolvedValueOnce(false)
    fireEvent.click(within(detailRowByRemark('迟到')).getByRole('button', { name: t('deleteButton') }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(deleteSpy).not.toHaveBeenCalled()

    confirmDialogMock.mockResolvedValueOnce(true)
    fireEvent.click(within(detailRowByRemark('迟到')).getByRole('button', { name: t('deleteButton') }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/conduct/details/2'))
    await waitFor(() => expect(screen.queryByText('迟到')).not.toBeInTheDocument())
    await waitFor(() => expect(summaryRequests.length).toBeGreaterThan(summaryCallsBefore))
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('5'))
    const opts = confirmDialogMock.mock.calls[0][0]
    expect(opts.title).toBe(t('deleteConfirmTitle'))
    expect(opts.message).toBe(t('deleteConfirmMessage'))
    expect(opts.danger).toBe(true)
  })

  it('deleting last detail uses accurate last-record confirm text, refreshes summary to 0 and shows notice', async () => {
    // Student 12 has exactly one detail (id 3).
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=12')
    await screen.findByText('助人为乐')
    expect(screen.getByTestId('student-total-score')).toHaveTextContent('7')
    const summaryCallsBefore = summaryRequests.length
    const detailsCallsBefore = detailRequests.length

    fireEvent.click(within(detailRowByRemark('助人为乐')).getByRole('button', { name: t('deleteButton') }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    const opts = confirmDialogMock.mock.calls[0][0]
    expect(opts.message).toBe(i18n.t('conduct:deleteLastConfirmMessage'))
    expect(opts.message).toContain('最后一条明细')
    expect(opts.message).not.toBe(t('deleteConfirmMessage'))

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/conduct/details/3'))
    await screen.findByText(t('detailsEmpty'))
    await waitFor(() => expect(detailRequests.length).toBeGreaterThan(detailsCallsBefore))
    await waitFor(() => expect(summaryRequests.length).toBeGreaterThan(summaryCallsBefore))
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('0'))
    await screen.findByText(t('lastDetailDeletedNotice', { name: '李四' }))
    expect(toastMock.success).toHaveBeenCalledWith(t('deleteSuccess'))
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('keeps dialog open on 400 create failure showing backend detail inline without toast.error or summary refetch', async () => {
    createError = { response: { status: 400, data: { detail: '分值不能为该类非法值' } } }
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('积极发言')
    const summaryCallsBefore = summaryRequests.length

    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-23T10:00' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    await within(dialog).findByText('分值不能为该类非法值')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(summaryRequests.length).toBe(summaryCallsBefore)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows 403 detail inline on list load and Network Error fallback without raw message', async () => {
    detailsGetError = { response: { status: 403, data: { detail: '无权查看该学生' } } }
    const { unmount } = renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByText('无权查看该学生')
    expect(toastMock.error).not.toHaveBeenCalled()
    unmount()

    getSpy.mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/conduct/details') return Promise.reject(new Error('Network Error'))
      if (url === '/classes') return Promise.resolve(sampleClasses as never)
      if (url === '/semesters') return Promise.resolve(sampleSemesters as never)
      if (url === '/students') return Promise.resolve({ total: 2, data: allStudents.slice(0, 2) } as never)
      if (url === '/conduct/summary') return Promise.resolve([] as never)
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)
    renderDetails('/conduct-details?class_id=1&term_id=3')
    await screen.findByText(t('detailsLoadFailed'))
    expect(screen.queryByText(/Network Error/)).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('defaults non-admin teacher without accessible classes safely with localized warning and no create POST', async () => {
    seedAuth('teacher', undefined)
    getSpy.mockImplementation(((url: string) => {
      if (url === '/classes') return Promise.resolve([] as never)
      if (url === '/semesters') return Promise.resolve(sampleSemesters as never)
      if (url === '/students') return Promise.resolve({ total: 0, data: [] } as never)
      if (url === '/conduct/summary') return Promise.resolve([] as never)
      if (url === '/conduct/details') return Promise.resolve([] as never)
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)
    renderDetails('/conduct-details')
    await screen.findByText(t('noClassesAvailable'))
    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    expect(within(dialog).getByText(t('errorStudentRequired'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
  })

  it('serializes rapid A→B→C class changes with sequence guard and ignores stale /students responses', async () => {
    const classes3 = [
      { id: 1, name: '一班', grade: 1, student_count: 2, created_at: '2026-09-01T00:00:00' },
      { id: 2, name: '二班', grade: 1, student_count: 1, created_at: '2026-09-01T00:00:00' },
      { id: 3, name: '三班', grade: 1, student_count: 2, created_at: '2026-09-01T00:00:00' },
    ]
    const rosterByClass: Record<number, { id: number; name: string; class_id: number }[]> = {
      1: [
        { id: 11, name: '张三', class_id: 1 },
        { id: 12, name: '李四', class_id: 1 },
      ],
      2: [{ id: 21, name: '王五', class_id: 2 }],
      3: [
        { id: 31, name: '赵六', class_id: 3 },
        { id: 32, name: '孙七', class_id: 3 },
      ],
    }
    type Roster = { total: number; data: { id: number; name: string; class_id: number }[] }
    const studentsDefB = deferred<Roster>()
    const studentsDefC = deferred<Roster>()
    const detailReqs: Record<string, unknown>[] = []

    getSpy.mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/classes') return Promise.resolve(classes3 as never)
      if (url === '/semesters') return Promise.resolve(sampleSemesters as never)
      if (url === '/students') {
        const cid = Number(params.class_id)
        if (cid === 2) return studentsDefB.promise as never
        if (cid === 3) return studentsDefC.promise as never
        const list = rosterByClass[cid] ?? []
        return Promise.resolve({ total: list.length, data: list } as never)
      }
      if (url === '/conduct/summary') return Promise.resolve([] as never)
      if (url === '/conduct/details') {
        detailReqs.push({ ...params })
        return Promise.resolve([] as never)
      }
      return Promise.resolve([] as never)
    }) as typeof apiClient.get)

    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11&order=asc')
    const classSelect = screen.getByLabelText(t('classLabel'))
    await waitFor(() => {
      expect(classSelect).toBeEnabled()
      expect(classSelect).toHaveValue('1')
      expect(detailReqs.length).toBeGreaterThan(0)
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('11')

    // Switch A(1) -> B(2): class select must not flip before /students resolves.
    fireEvent.change(classSelect, { target: { value: '2' } })
    expect(classSelect).toHaveValue('1')

    // Change term & order while B is in flight; later commits must read latest values.
    fireEvent.change(screen.getByLabelText(t('termLabel')), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(t('timeOrderLabel')), { target: { value: 'desc' } })

    // Switch B(2) -> C(3) before B resolves.
    fireEvent.change(classSelect, { target: { value: '3' } })
    expect(classSelect).toHaveValue('1')

    // C resolves first.
    await act(async () => {
      studentsDefC.resolve({ total: 2, data: rosterByClass[3] })
      await studentsDefC.promise
    })
    await waitFor(() => {
      expect(screen.getByLabelText(t('classLabel'))).toHaveValue('3')
    })
    const studentSelect = screen.getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(studentSelect.value).toBe('')
    expect(Array.from(studentSelect.options).map((o) => o.textContent)).toEqual([
      t('allStudentsPlaceholder'),
      '赵六',
      '孙七',
    ])
    const readSearch = () =>
      new URLSearchParams((screen.getByTestId('location').textContent ?? '').split('?')[1] ?? '')
    await waitFor(() => {
      const sp = readSearch()
      expect(sp.get('class_id')).toBe('3')
      expect(sp.get('term_id')).toBe('2')
      expect(sp.get('order')).toBe('desc')
    })
    expect(readSearch().get('student_id')).toBeNull()

    // B resolves late and must be ignored completely.
    await act(async () => {
      studentsDefB.resolve({ total: 1, data: rosterByClass[2] })
      await studentsDefB.promise
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('3')
    const studentSelectAfterB = screen.getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(studentSelectAfterB.value).toBe('')
    expect(Array.from(studentSelectAfterB.options).map((o) => o.textContent)).toEqual([
      t('allStudentsPlaceholder'),
      '赵六',
      '孙七',
    ])
    expect(readSearch().get('class_id')).toBe('3')
    expect(readSearch().get('student_id')).toBeNull()

    // Never requested details with a new class_id combined with an old class student_id.
    const studentToClass = new Map<number, number>()
    for (const [cidStr, list] of Object.entries(rosterByClass)) {
      for (const s of list) studentToClass.set(s.id, Number(cidStr))
    }
    for (const req of detailReqs) {
      if (req.class_id != null && req.student_id != null) {
        expect(studentToClass.get(Number(req.student_id))).toBe(Number(req.class_id))
      }
    }
    const lastReq = detailReqs.at(-1)!
    expect(lastReq.class_id).toBe(3)
    expect(lastReq.term_id).toBe(2)
    expect('student_id' in lastReq).toBe(false)
    expect(lastReq.order).toBe('desc')
  })

  it('keeps current class, studentId and URL on class /students failure with persistent inline error', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11&order=desc')
    await screen.findByText('积极发言')
    const baseImpl = getSpy.getMockImplementation()!
    let rejectMode: 'detail' | 'network' = 'detail'
    getSpy.mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/students' && Number(params.class_id) === 2) {
        if (rejectMode === 'network') return Promise.reject(new Error('Network Error'))
        return Promise.reject({ response: { status: 400, data: { detail: '加载二班学生失败' } } })
      }
      return baseImpl(url, config)
    }) as typeof apiClient.get)

    fireEvent.change(screen.getByLabelText(t('classLabel')), { target: { value: '2' } })
    await screen.findByText('加载二班学生失败')

    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('1')
    const studentSelect = screen.getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(studentSelect.value).toBe('11')
    const optionLabels = Array.from(studentSelect.options).map((o) => o.textContent)
    expect(optionLabels).toContain('张三')
    expect(optionLabels).toContain('李四')
    expect(optionLabels).not.toContain('王五')
    const readSearch = () =>
      new URLSearchParams((screen.getByTestId('location').textContent ?? '').split('?')[1] ?? '')
    expect(readSearch().get('class_id')).toBe('1')
    expect(readSearch().get('student_id')).toBe('11')
    expect(readSearch().get('term_id')).toBe('3')
    expect(toastMock.error).not.toHaveBeenCalled()

    // Force a subsequent successful details request via 查询 button; students error must survive.
    const beforeDetails = detailRequests.length
    fireEvent.click(screen.getByRole('button', { name: t('queryButton') }))
    await waitFor(() => expect(detailRequests.length).toBeGreaterThan(beforeDetails))
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(screen.getByText('加载二班学生失败')).toBeInTheDocument()
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('11')

    // Fallback to localized message on non-detail error without leaking Network Error.
    rejectMode = 'network'
    fireEvent.change(screen.getByLabelText(t('classLabel')), { target: { value: '2' } })
    await screen.findByText(t('detailsLoadFailed'))
    expect(screen.queryByText(/Network Error/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('1')
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('11')
    expect(readSearch().get('student_id')).toBe('11')
  })

  it('switches student filter, URL and total card to newly created student when create dialog selects another student', async () => {
    summaryTotalMap = { 11: 3, 12: 42 }
    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11&order=desc')
    await screen.findByText('积极发言')
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('3'))
    const summaryCallsBefore = summaryRequests.length

    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    const dialogStudent = within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(dialogStudent).toHaveValue('11')
    fireEvent.change(dialogStudent, { target: { value: '12' } })
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-26T10:00' },
    })
    fireEvent.change(within(dialog).getByLabelText(t('remarkColumn')), {
      target: { value: '给李四加分' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect(postSpy).toHaveBeenCalledWith('/conduct/details', {
      student_id: 12,
      term_id: 3,
      score: 5,
      remark: '给李四加分',
      record_time: '2026-12-26T10:00:00',
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await screen.findByText('给李四加分')

    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('12')
    expect(screen.getByLabelText(t('classLabel'))).toHaveValue('1')
    expect(screen.getByLabelText(t('termLabel'))).toHaveValue('3')
    expect(screen.getByLabelText(t('timeOrderLabel'))).toHaveValue('desc')

    await waitFor(() => {
      const sp = new URLSearchParams(
        (screen.getByTestId('location').textContent ?? '').split('?')[1] ?? '',
      )
      expect(sp.get('class_id')).toBe('1')
      expect(sp.get('term_id')).toBe('3')
      expect(sp.get('student_id')).toBe('12')
      expect(sp.get('order')).toBe('desc')
      expect(sp.get('semester')).toBeNull()
    })

    await waitFor(() => {
      expect(detailRequests.at(-1)).toMatchObject({ student_id: 12, class_id: 1, term_id: 3 })
    })
    await waitFor(() => expect(summaryRequests.length).toBeGreaterThan(summaryCallsBefore))
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('42'))
  })

  it('keeps original student filter and never writes semester alias when create dialog keeps default student', async () => {
    renderDetails('/conduct-details?class_id=1&semester=3&student_id=11&order=asc')
    await screen.findByText('积极发言')

    fireEvent.click(screen.getByRole('button', { name: t('addRecordButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    expect((within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement).value).toBe('11')
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '4' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-25T09:00' },
    })
    fireEvent.change(within(dialog).getByLabelText(t('remarkColumn')), {
      target: { value: '未改选学生记录' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect((postSpy.mock.calls[0][1] as { student_id: number; term_id: number }).student_id).toBe(11)
    expect((postSpy.mock.calls[0][1] as { term_id: number }).term_id).toBe(3)
    await screen.findByText('未改选学生记录')
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('11')

    const sp = new URLSearchParams((screen.getByTestId('location').textContent ?? '').split('?')[1] ?? '')
    expect(sp.get('student_id')).toBe('11')
    expect(sp.get('class_id')).toBe('1')
    expect(sp.get('term_id')).toBe('3')
    expect(sp.get('order')).toBe('asc')
    expect(sp.get('semester')).toBeNull()
  })

  it('shows deleted student name in last-detail notice without orphan total card in all-students view', async () => {
    renderDetails('/conduct-details?class_id=1&term_id=3')
    await screen.findByText('助人为乐')
    expect(screen.getByText('积极发言')).toBeInTheDocument()
    expect(screen.queryByTestId('student-total-score')).not.toBeInTheDocument()
    expect(screen.getByText(t('allStudentsSummaryTitle', { count: 3 }))).toBeInTheDocument()

    fireEvent.click(within(detailRowByRemark('助人为乐')).getByRole('button', { name: t('deleteButton') }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(confirmDialogMock.mock.calls[0][0].message).toBe(t('deleteLastConfirmMessage'))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/conduct/details/3'))
    await waitFor(() => expect(screen.queryByText('助人为乐')).not.toBeInTheDocument())

    await screen.findByText(t('lastDetailDeletedNotice', { name: '李四' }))
    expect(screen.getByText('积极发言')).toBeInTheDocument()
    expect(screen.getByText('迟到')).toBeInTheDocument()
    expect(screen.getByText(t('allStudentsSummaryTitle', { count: 2 }))).toBeInTheDocument()
    expect(screen.queryByTestId('student-total-score')).not.toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('disables filter controls while initial listStudents request is still pending', async () => {
    const studentsDeferred = deferred<{ total: number; data: typeof allStudents }>()
    const baseImpl = getSpy.getMockImplementation()!
    let studentsCalls = 0
    getSpy.mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/students') {
        studentsCalls += 1
        return studentsDeferred.promise as never
      }
      return baseImpl(url, config)
    }) as typeof apiClient.get)

    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11')
    await screen.findByRole('option', { name: '一班' })
    await waitFor(() => expect(studentsCalls).toBeGreaterThan(0))

    const labels = [t('classLabel'), t('termLabel'), t('studentLabel'), t('timeOrderLabel')]
    for (const label of labels) {
      expect(screen.getByLabelText(label)).toBeDisabled()
    }

    await act(async () => {
      studentsDeferred.resolve({ total: 2, data: allStudents.slice(0, 2) })
      await studentsDeferred.promise
    })
    await waitFor(() => {
      for (const label of labels) {
        expect(screen.getByLabelText(label)).toBeEnabled()
      }
    })
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('11')
  })

  it('disables create record button while class change listStudents is in flight and opens with only new class students after resolve', async () => {
    const class2Students = [{ id: 21, name: '王五', class_id: 2 }]
    type Roster = { total: number; data: { id: number; name: string; class_id: number }[] }
    const studentsDefB = deferred<Roster>()
    const baseImpl = getSpy.getMockImplementation()!
    getSpy.mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {}
      if (url === '/students' && Number(params.class_id) === 2) {
        return studentsDefB.promise as never
      }
      return baseImpl(url, config)
    }) as typeof apiClient.get)

    renderDetails('/conduct-details?class_id=1&term_id=3&student_id=11&order=asc')
    await screen.findByText('积极发言')
    const addButton = screen.getByRole('button', { name: t('addRecordButton') })
    const queryButton = screen.getByRole('button', { name: t('queryButton') })
    await waitFor(() => {
      expect(addButton).toBeEnabled()
      expect(queryButton).toBeEnabled()
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('11')

    fireEvent.change(screen.getByLabelText(t('classLabel')), { target: { value: '2' } })

    try {
      // Class select stays enabled for rapid A→B→C switching (I-1 behavior unchanged).
      expect(screen.getByLabelText(t('classLabel'))).toHaveValue('1')
      expect(screen.getByLabelText(t('classLabel'))).toBeEnabled()
      expect(addButton).toBeDisabled()
      fireEvent.click(addButton)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    } finally {
      // Always settle the in-flight request so a RED assertion failure never leaks pending promises.
      await act(async () => {
        studentsDefB.resolve({ total: 1, data: class2Students })
        await studentsDefB.promise
      })
      await waitFor(() => {
        expect(screen.getByLabelText(t('classLabel'))).toHaveValue('2')
        expect(screen.queryByRole('status')).not.toBeInTheDocument()
      })
    }

    expect(addButton).toBeEnabled()
    fireEvent.click(addButton)
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    const dialogStudent = within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(Array.from(dialogStudent.options).map((o) => o.textContent)).toEqual([
      t('selectStudentPlaceholder'),
      '王五',
    ])
    expect(Array.from(dialogStudent.options).map((o) => o.textContent)).not.toContain('张三')
    expect(dialogStudent.value).toBe('')

    fireEvent.change(dialogStudent, { target: { value: '21' } })
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-26T10:00' },
    })
    fireEvent.change(within(dialog).getByLabelText(t('remarkColumn')), {
      target: { value: '二班正常记分' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect((postSpy.mock.calls[0][1] as { student_id: number }).student_id).toBe(21)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await screen.findByText('二班正常记分')
    await waitFor(() => expect(screen.getByTestId('student-total-score')).toHaveTextContent('5'))
    await waitFor(() => {
      const sp = new URLSearchParams(
        (screen.getByTestId('location').textContent ?? '').split('?')[1] ?? '',
      )
      expect(sp.get('class_id')).toBe('2')
      expect(sp.get('student_id')).toBe('21')
    })
    const studentToClass = new Map<number, number>([
      [11, 1],
      [12, 1],
      [21, 2],
    ])
    for (const req of detailRequests) {
      if (req.class_id != null && req.student_id != null) {
        expect(studentToClass.get(Number(req.student_id))).toBe(Number(req.class_id))
      }
    }
  })

  it('disables create record and query buttons while initial listStudents is pending and rejects cross-class URL student after init', async () => {
    const class2Students = [{ id: 21, name: '王五', class_id: 2 }]
    const initStudentsDeferred = deferred<{
      total: number
      data: { id: number; name: string; class_id: number }[]
    }>()
    const baseImpl = getSpy.getMockImplementation()!
    let studentsCalls = 0
    getSpy.mockImplementation(((url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/students') {
        studentsCalls += 1
        return initStudentsDeferred.promise as never
      }
      return baseImpl(url, config)
    }) as typeof apiClient.get)

    renderDetails('/conduct-details?class_id=2&term_id=3&student_id=11&order=asc')
    await screen.findByRole('option', { name: '二班' })
    await waitFor(() => expect(studentsCalls).toBeGreaterThan(0))

    const addButton = screen.getByRole('button', { name: t('addRecordButton') })
    const queryButton = screen.getByRole('button', { name: t('queryButton') })
    try {
      expect(queryButton).toBeDisabled()
      expect(addButton).toBeDisabled()
      fireEvent.click(addButton)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    } finally {
      await act(async () => {
        initStudentsDeferred.resolve({ total: 1, data: class2Students })
        await initStudentsDeferred.promise
      })
      await waitFor(() => {
        expect(queryButton).toBeEnabled()
        expect(screen.getByLabelText(t('classLabel'))).toHaveValue('2')
      })
    }

    expect(addButton).toBeEnabled()
    expect(screen.getByLabelText(t('studentLabel'))).toHaveValue('')
    await waitFor(() => {
      const sp = new URLSearchParams(
        (screen.getByTestId('location').textContent ?? '').split('?')[1] ?? '',
      )
      expect(sp.get('class_id')).toBe('2')
      expect(sp.get('student_id')).toBeNull()
    })

    fireEvent.click(addButton)
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    const dialogStudent = within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(Array.from(dialogStudent.options).map((o) => o.textContent)).toEqual([
      t('selectStudentPlaceholder'),
      '王五',
    ])
    expect(dialogStudent.value).toBe('')
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '4' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    expect(within(dialog).getByText(t('errorStudentRequired'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: t('cancelButton') }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
  })

  it('rejects create submit in dialog when defaultStudentId is not in current students options', async () => {
    const onOpenChange = vi.fn()
    const onSaved = vi.fn()
    renderWithProviders(
      <ConductDetailFormDialog
        open={true}
        mode="create"
        detail={null}
        termId={3}
        defaultStudentId={11}
        students={[{ id: 21, name: '王五', class_id: 2 }]}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />,
    )
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    const studentSelect = within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(Array.from(studentSelect.options).map((o) => o.value)).toEqual(['', '21'])
    // Browser select renders blank because option 11 is absent, while internal state holds 11.
    expect(studentSelect.value).toBe('')

    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-26T10:00' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    expect(within(dialog).getByText(t('errorStudentRequired'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('rejects create submit in dialog when students list is replaced under a stale defaultStudentId snapshot', async () => {
    const onOpenChange = vi.fn()
    const onSaved = vi.fn()
    const { rerender } = renderWithProviders(
      <ConductDetailFormDialog
        open={true}
        mode="create"
        detail={null}
        termId={3}
        defaultStudentId={11}
        students={allStudents.slice(0, 2)}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />,
    )
    const dialog = await screen.findByRole('dialog', { name: t('createDialogTitle') })
    const studentSelect = within(dialog).getByLabelText(t('studentLabel')) as HTMLSelectElement
    expect(studentSelect).toHaveValue('11')

    // Dialog stays open while page students list switches to class 2; defaultStudentId snapshot stays 11.
    rerender(
      <ConductDetailFormDialog
        open={true}
        mode="create"
        detail={null}
        termId={3}
        defaultStudentId={11}
        students={[{ id: 21, name: '王五', class_id: 2 }]}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />,
    )
    expect(studentSelect).toHaveValue('')

    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.change(within(dialog).getByLabelText(t('timeColumn')), {
      target: { value: '2026-12-26T10:00' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))

    expect(within(dialog).getByText(t('errorStudentRequired'))).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()

    // Selecting a valid student from the new roster still submits normally.
    fireEvent.change(studentSelect, { target: { value: '21' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('saveButton') }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect((postSpy.mock.calls[0][1] as { student_id: number }).student_id).toBe(21)
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('create', 21))
  })
})
