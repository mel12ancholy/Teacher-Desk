import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import PointsPage from './PointsPage'
import PointsDisplayPage from './PointsDisplayPage'
import type {
  PointExchangeItem,
  PointItem,
  PointRecordItem,
  PointRule,
  PointStats,
  StudentPointAccount,
} from './types'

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

const t = (key: string, vars?: Record<string, string | number>) =>
  String(vars ? i18n.t(`points:${key}`, vars) : i18n.t(`points:${key}`))
const tc = (key: string) => String(i18n.t(`common:${key}`))

const classes = [
  { id: 1, name: '初一1班', grade: '初一' },
  { id: 2, name: '初一2班', grade: '初一' },
]

function seedAuth(role: string, classId: number | null = 1, id = 99) {
  useAuthStore.setState({
    token: 'tok',
    userInfo: { id, username: 'teacher', real_name: '王老师', role, class_id: classId },
    isLoggedIn: true,
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
    classId: classId ?? undefined,
  })
}

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>
}

describe('PointsPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>

  let stats: PointStats
  let ranking: Array<{ student_id: number; student_name: string; class_name: string; total_points: number; rank: number; class_id: number }>
  let rules: PointRule[]
  let items: PointItem[]
  let exchanges: PointExchangeItem[]
  let accounts: Record<number, StudentPointAccount>
  let recordsByStudent: Record<number, PointRecordItem[]>
  let nextId: number
  let exchangePostError: unknown
  let rankingGetError: unknown

  function rankingParamsList(): Array<Record<string, unknown>> {
    return getSpy.mock.calls
      .filter((c) => c[0] === '/points/ranking')
      .map((c) => ((c[1] as { params?: Record<string, unknown> } | undefined)?.params ?? {}))
  }

  beforeEach(async () => {
    await ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    localStorage.clear()
    seedAuth('admin', null, 1)
    vi.clearAllMocks()
    confirmDialogMock.mockResolvedValue(true)

    stats = {
      total_students: 40,
      active_students: 25,
      total_points_distributed: 800,
      total_points_exchanged: 300,
      top_students: [],
    }
    ranking = [
      { student_id: 11, student_name: '张三', class_name: '初一1班', total_points: 120, rank: 1, class_id: 1 },
      { student_id: 12, student_name: '李四', class_name: '初一2班', total_points: 95, rank: 2, class_id: 2 },
    ]
    rules = [
      {
        id: 5,
        name: '课堂积极发言',
        description: '主动回答问题',
        category: 'behavior',
        points: 10,
        condition_type: 'manual',
        condition_value: null,
        is_active: true,
        created_at: '2026-12-01T08:00:00',
      },
    ]
    items = [
      {
        id: 7,
        name: '精美笔记本',
        description: 'A5 笔记本',
        item_type: 'physical',
        points_cost: 50,
        stock: 10,
        image_url: null,
        is_active: true,
        created_at: '2026-12-01T08:00:00',
      },
    ]
    exchanges = Array.from({ length: 25 }, (_, idx) => ({
      id: idx + 1,
      student_id: 11,
      item_id: 7,
      points_spent: 50,
      quantity: 1,
      status: idx === 0 ? 'pending' : 'completed',
      exchange_time: '2026-12-20T10:00:00',
      pickup_time: idx === 0 ? null : '2026-12-21T10:00:00',
      operator_name: '王老师',
      remark: null,
      student_name: '张三',
      item_name: '精美笔记本',
    }))
    accounts = {
      11: {
        id: 101,
        student_id: 11,
        total_points: 120,
        available_points: 80,
        total_earned: 150,
        total_spent: 70,
        student_name: '张三',
        class_name: '初一1班',
      },
      12: {
        id: 102,
        student_id: 12,
        total_points: 95,
        available_points: 60,
        total_earned: 95,
        total_spent: 35,
        student_name: '李四',
        class_name: '初一2班',
      },
    }
    recordsByStudent = {
      11: Array.from({ length: 25 }, (_, idx) => ({
        id: idx + 1,
        student_id: 11,
        rule_id: 5,
        points: idx % 2 === 0 ? 10 : -5,
        balance_after: 100 + idx,
        source_type: 'manual',
        source_id: null,
        description: `流水说明-${idx + 1}`,
        operator_name: '王老师',
        created_at: '2026-12-20T09:00:00',
      })),
    }
    nextId = 500
    exchangePostError = undefined
    rankingGetError = undefined

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string, config?: unknown) => {
      const params = ((config as { params?: Record<string, unknown> } | undefined)?.params ?? {}) as Record<string, unknown>
      if (url === '/points/stats') return Promise.resolve({ ...stats }) as never
      if (url === '/points/ranking') {
        if (rankingGetError) return Promise.reject(rankingGetError) as never
        const classId = params.class_id ? Number(params.class_id) : null
        const limit = Number(params.limit ?? 50)
        const filtered = ranking.filter((r) => (classId ? r.class_id === classId : true)).slice(0, limit)
        return Promise.resolve(filtered.map(({ class_id: _cid, ...rest }, i) => ({ ...rest, rank: i + 1 }))) as never
      }
      if (url === '/points/rules') {
        const cat = params.category ? String(params.category) : null
        return Promise.resolve(rules.filter((r) => r.is_active !== false && (!cat || r.category === cat))) as never
      }
      if (url === '/points/items') {
        const type = params.item_type ? String(params.item_type) : null
        return Promise.resolve(items.filter((it) => it.is_active !== false && (!type || it.item_type === type))) as never
      }
      if (url === '/points/exchanges') {
        const st = params.status ? String(params.status) : null
        const page = Number(params.page ?? 1)
        const pageSize = Number(params.page_size ?? 20)
        const filtered = exchanges.filter((e) => (!st || e.status === st))
        return Promise.resolve({
          total: filtered.length,
          data: filtered.slice((page - 1) * pageSize, page * pageSize),
        }) as never
      }
      const studentMatch = /^\/points\/students\/(\d+)$/.exec(url)
      if (studentMatch) {
        const sid = Number(studentMatch[1])
        return Promise.resolve(accounts[sid] ?? { id: sid, student_id: sid, total_points: 0, available_points: 0, total_earned: 0, total_spent: 0 }) as never
      }
      const recordsMatch = /^\/points\/records\/(\d+)$/.exec(url)
      if (recordsMatch) {
        const sid = Number(recordsMatch[1])
        const page = Number(params.page ?? 1)
        const pageSize = Number(params.page_size ?? 20)
        const all = recordsByStudent[sid] ?? []
        return Promise.resolve({ total: all.length, data: all.slice((page - 1) * pageSize, page * pageSize) }) as never
      }
      if (url === '/classes') return Promise.resolve(classes) as never
      if (url === '/students') {
        return Promise.resolve({
          total: 2,
          data: [
            { id: 11, name: '张三', class_id: 1, class_name: '初一1班' },
            { id: 12, name: '李四', class_id: 2, class_name: '初一2班' },
          ],
        }) as never
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`)) as never
    })

    postSpy = vi.spyOn(apiClient, 'post').mockImplementation((url: string, body?: unknown) => {
      const data = (body ?? {}) as Record<string, unknown>
      const addMatch = /^\/points\/students\/(\d+)\/add$/.exec(url)
      if (addMatch) {
        const sid = Number(addMatch[1])
        const acc = accounts[sid] ?? { id: sid, student_id: sid, total_points: 0, available_points: 0, total_earned: 0, total_spent: 0 }
        const pts = Number(data.points)
        acc.total_points += pts
        acc.available_points += pts
        acc.total_earned += pts
        accounts[sid] = acc
        stats.total_points_distributed += pts
        stats.total_students += 0
        return Promise.resolve({ message: 'ok', current_points: acc.total_points }) as never
      }
      if (url === '/points/exchange') {
        if (exchangePostError) return Promise.reject(exchangePostError) as never
        const item = items.find((it) => it.id === Number(data.item_id))
        const stu = [{ id: 11, name: '张三' }, { id: 12, name: '李四' }].find((s) => s.id === Number(data.student_id))
        const qty = Number(data.quantity ?? 1)
        if (item && item.stock !== -1) item.stock -= qty
        exchanges.unshift({
          id: nextId++,
          student_id: Number(data.student_id),
          item_id: Number(data.item_id),
          points_spent: (item?.points_cost ?? 0) * qty,
          quantity: qty,
          status: 'pending',
          exchange_time: '2026-12-29T10:00:00',
          pickup_time: null,
          operator_name: '王老师',
          remark: null,
          student_name: stu?.name ?? null,
          item_name: item?.name ?? null,
        })
        stats.total_points_exchanged += (item?.points_cost ?? 0) * qty
        return Promise.resolve({ message: 'ok', exchange_id: nextId }) as never
      }
      if (url === '/points/rules') {
        const rule: PointRule = {
          id: nextId++,
          name: String(data.name),
          description: (data.description as string | null) ?? null,
          category: String(data.category),
          points: Number(data.points),
          condition_type: String(data.condition_type),
          condition_value: (data.condition_value as string | null) ?? null,
          is_active: true,
          created_at: '2026-12-29T10:00:00',
        }
        rules.push(rule)
        return Promise.resolve(rule) as never
      }
      if (url === '/points/items') {
        const item: PointItem = {
          id: nextId++,
          name: String(data.name),
          description: (data.description as string | null) ?? null,
          item_type: String(data.item_type),
          points_cost: Number(data.points_cost),
          stock: Number(data.stock ?? -1),
          image_url: (data.image_url as string | null) ?? null,
          is_active: true,
          created_at: '2026-12-29T10:00:00',
        }
        items.push(item)
        return Promise.resolve(item) as never
      }
      return Promise.reject(new Error(`Unexpected POST ${url}`)) as never
    })

    putSpy = vi.spyOn(apiClient, 'put').mockImplementation((url: string, body?: unknown) => {
      const data = (body ?? {}) as Record<string, unknown>
      const ruleMatch = /^\/points\/rules\/(\d+)$/.exec(url)
      if (ruleMatch) {
        const rule = rules.find((r) => r.id === Number(ruleMatch[1]))
        if (rule) Object.assign(rule, data)
        return Promise.resolve(rule) as never
      }
      const itemMatch = /^\/points\/items\/(\d+)$/.exec(url)
      if (itemMatch) {
        const item = items.find((it) => it.id === Number(itemMatch[1]))
        if (item) Object.assign(item, data)
        return Promise.resolve(item) as never
      }
      const completeMatch = /^\/points\/exchanges\/(\d+)\/complete$/.exec(url)
      if (completeMatch) {
        const ex = exchanges.find((e) => e.id === Number(completeMatch[1]))
        if (ex) {
          ex.status = 'completed'
          ex.pickup_time = '2026-12-29T11:00:00'
        }
        return Promise.resolve({ message: 'ok' }) as never
      }
      return Promise.reject(new Error(`Unexpected PUT ${url}`)) as never
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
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

  it('loads stat cards and ranking with limit=50 and never calls legacy /points/my', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    expect(screen.getByTestId('stat-total-students')).toHaveTextContent('40')
    expect(screen.getByTestId('stat-active-students')).toHaveTextContent('25')
    expect(screen.getByTestId('stat-distributed')).toHaveTextContent('800')
    expect(screen.getByTestId('stat-exchanged')).toHaveTextContent('300')
    expect(rankingParamsList()[0]).toEqual({ limit: 50 })
    const calledUrls = getSpy.mock.calls.map((c) => String(c[0]))
    expect(calledUrls.some((u) => u.includes('/points/my'))).toBe(false)
  })

  it('reads initial class_id query and filters ranking by selected class', async () => {
    renderWithProviders(<PointsPage />, { route: '/points?class_id=2' })
    await screen.findByText('李四')
    expect(rankingParamsList()[0]).toEqual({ limit: 50, class_id: 2 })

    const classSelect = screen.getByLabelText(t('classFilterLabel'))
    fireEvent.change(classSelect, { target: { value: '1' } })
    await waitFor(() => expect(rankingParamsList().at(-1)).toEqual({ limit: 50, class_id: 1 }))

    fireEvent.change(classSelect, { target: { value: '' } })
    await waitFor(() => expect(rankingParamsList().at(-1)).toEqual({ limit: 50 }))
  })

  it('hides rule and item catalog write buttons for non-admin staff while keeping staff actions', async () => {
    seedAuth('class_teacher', 1)
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')

    fireEvent.click(screen.getByRole('tab', { name: t('tabRules') }))
    const rulesPanel = screen.getByRole('tabpanel', { name: t('tabRules') })
    expect(within(rulesPanel).queryByRole('button', { name: t('createRuleButton') })).toBeNull()
    expect(within(rulesPanel).queryByRole('button', { name: tc('edit') })).toBeNull()
    expect(within(rulesPanel).queryByRole('button', { name: t('deactivateRuleButton') })).toBeNull()
    expect(within(rulesPanel).getByRole('button', { name: t('grantPointsButton') })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: t('tabShop') }))
    const shopPanel = screen.getByRole('tabpanel', { name: t('tabShop') })
    expect(within(shopPanel).queryByRole('button', { name: t('createItemButton') })).toBeNull()
    expect(within(shopPanel).queryByRole('button', { name: tc('edit') })).toBeNull()
    expect(within(shopPanel).queryByRole('button', { name: t('deactivateItemButton') })).toBeNull()
    expect(within(shopPanel).getByRole('button', { name: t('exchangeButton') })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: t('tabExchanges') }))
    const exPanel = screen.getByRole('tabpanel', { name: t('tabExchanges') })
    expect(within(exPanel).getAllByRole('button', { name: t('completeExchangeButton') }).length).toBe(1)
  })

  it('hides grant-points and exchange-complete actions for non-staff roles', async () => {
    seedAuth('student', 1)
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabRules') }))
    const rulesPanel = screen.getByRole('tabpanel', { name: t('tabRules') })
    expect(within(rulesPanel).queryByRole('button', { name: t('grantPointsButton') })).toBeNull()
    expect(screen.queryByRole('button', { name: t('adjustPointsButton') })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: t('tabExchanges') }))
    const exPanel = screen.getByRole('tabpanel', { name: t('tabExchanges') })
    expect(within(exPanel).queryByRole('button', { name: t('completeExchangeButton') })).toBeNull()
  })

  it('grants points from a rule with deduct direction, exact payload and refreshes stats and ranking', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    const statsCallsBefore = getSpy.mock.calls.filter((c) => c[0] === '/points/stats').length

    fireEvent.click(screen.getByRole('tab', { name: t('tabRules') }))
    const rulesPanel = screen.getByRole('tabpanel', { name: t('tabRules') })
    fireEvent.click(within(rulesPanel).getByRole('button', { name: t('grantPointsButton') }))

    const dialog = await screen.findByRole('dialog', { name: t('addPointsDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('addPointsStudentLabel')), { target: { value: '11' } })
    const amountInput = within(dialog).getByLabelText(t('pointsAmountLabel')) as HTMLInputElement
    expect(amountInput.value).toBe('10')
    expect((within(dialog).getByLabelText(t('pointsReasonLabel')) as HTMLInputElement).value).toBe('课堂积极发言')

    fireEvent.click(within(dialog).getByRole('radio', { name: t('directionDeduct') }))
    fireEvent.click(within(dialog).getByRole('button', { name: tc('confirm') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/points/students/11/add', {
      student_id: 11,
      points: -10,
      description: '课堂积极发言',
      source_type: 'manual',
      rule_id: 5,
    }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('addPointsDialogTitle') })).toBeNull())
    expect(toastMock.success).toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(getSpy.mock.calls.filter((c) => c[0] === '/points/stats').length).toBeGreaterThan(statsCallsBefore)
    expect(rankingParamsList().length).toBeGreaterThanOrEqual(2)
  })

  it('validates student, non-zero integer points and reason without sending POST', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('button', { name: t('adjustPointsButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('addPointsDialogTitle') })

    fireEvent.change(within(dialog).getByLabelText(t('pointsAmountLabel')), { target: { value: '0' } })
    fireEvent.change(within(dialog).getByLabelText(t('pointsReasonLabel')), { target: { value: '   ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('confirm') }))

    await screen.findByText(t('errorStudentRequired'))
    expect(screen.getByText(t('errorPointsNonZeroInteger'))).toBeInTheDocument()
    expect(screen.getByText(t('errorReasonRequired'))).toBeInTheDocument()
    expect(postSpy.mock.calls.some((c) => String(c[0]).includes('/add'))).toBe(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('accepts a negative integer typed directly and sends negative signed points', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('button', { name: t('adjustPointsButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('addPointsDialogTitle') })

    fireEvent.change(within(dialog).getByLabelText(t('addPointsStudentLabel')), { target: { value: '12' } })
    fireEvent.change(within(dialog).getByLabelText(t('pointsAmountLabel')), { target: { value: '-15' } })
    fireEvent.change(within(dialog).getByLabelText(t('pointsReasonLabel')), { target: { value: '未交作业' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('confirm') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/points/students/12/add', {
      student_id: 12,
      points: -15,
      description: '未交作业',
      source_type: 'manual',
    }))
  })

  it('exchanges an item with exact payload and refreshes exchanges, stats and shop items', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabShop') }))
    const card = await screen.findByTestId('shop-item-7')

    fireEvent.click(within(card).getByRole('button', { name: t('exchangeButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('exchangeDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('exchangeStudentLabel')), { target: { value: '11' } })
    fireEvent.change(within(dialog).getByLabelText(t('exchangeQuantityLabel')), { target: { value: '2' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('exchangeSubmitButton') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/points/exchange', {
      item_id: 7,
      quantity: 2,
      student_id: 11,
    }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('exchangeDialogTitle') })).toBeNull())
    await waitFor(() => {
      expect(within(screen.getByTestId('shop-item-7')).getByText(t('stockCount', { count: 8 }))).toBeInTheDocument()
    })
    expect(toastMock.success).toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows backend 400 detail inline on exchange failure and warns on low balance without toast.error', async () => {
    exchangePostError = {
      response: { status: 400, data: { detail: '积分不足，需要100积分，当前可用5积分' } },
    }
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabShop') }))
    const card = await screen.findByTestId('shop-item-7')
    fireEvent.click(within(card).getByRole('button', { name: t('exchangeButton') }))

    const dialog = await screen.findByRole('dialog', { name: t('exchangeDialogTitle') })
    // Lower available balance below cost (50) before selecting student to trigger proactive balance hint.
    accounts[11].available_points = 5
    fireEvent.change(within(dialog).getByLabelText(t('exchangeStudentLabel')), { target: { value: '11' } })
    await within(dialog).findByText(t('insufficientPointsHint', { available: 5, required: 50 }))

    fireEvent.click(within(dialog).getByRole('button', { name: t('exchangeSubmitButton') }))
    await within(dialog).findByText('积分不足，需要100积分，当前可用5积分')
    expect(screen.getByRole('dialog', { name: t('exchangeDialogTitle') })).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('completes only pending exchanges and supports status filter and pagination reset', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabExchanges') }))
    const panel = screen.getByRole('tabpanel', { name: t('tabExchanges') })
    await within(panel).findByText('精美笔记本')

    const completeButtons = within(panel).getAllByRole('button', { name: t('completeExchangeButton') })
    expect(completeButtons).toHaveLength(1)
    fireEvent.click(completeButtons[0])
    await waitFor(() => expect(putSpy).toHaveBeenCalledWith('/points/exchanges/1/complete'))
    await waitFor(() => expect(within(panel).queryByRole('button', { name: t('completeExchangeButton') })).toBeNull())
    expect(toastMock.success).toHaveBeenCalled()

    // Go to page 2 then change status filter -> resets to page 1 and sends status param.
    fireEvent.click(within(panel).getByRole('button', { name: tc('next') }))
    await waitFor(() => {
      const last = getSpy.mock.calls.filter((c) => c[0] === '/points/exchanges').at(-1)
      expect((last?.[1] as { params: Record<string, unknown> }).params.page).toBe(2)
    })

    fireEvent.change(within(panel).getByLabelText(t('exchangeStatusFilterLabel')), { target: { value: 'pending' } })
    await waitFor(() => {
      const last = getSpy.mock.calls.filter((c) => c[0] === '/points/exchanges').at(-1)
      expect((last?.[1] as { params: Record<string, unknown> }).params).toEqual({
        page: 1,
        page_size: 20,
        status: 'pending',
      })
    })
  })

  it('opens per-student point records with account balance and paginates records', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    const nameCell = await screen.findByText('张三')
    const row = nameCell.closest('tr')
    expect(row).not.toBeNull()
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: t('viewRecordsButton') }))

    const panel = screen.getByRole('tabpanel', { name: t('tabRecords') })
    await within(panel).findByText('流水说明-1')
    expect(getSpy).toHaveBeenCalledWith('/points/records/11', { params: { page: 1, page_size: 20 } })
    expect(getSpy).toHaveBeenCalledWith('/points/students/11')
    expect(within(panel).getByTestId('account-available-points')).toHaveTextContent('80')

    fireEvent.click(within(panel).getByRole('button', { name: tc('next') }))
    await waitFor(() => expect(getSpy).toHaveBeenCalledWith('/points/records/11', { params: { page: 2, page_size: 20 } }))
  })

  it('performs admin rule create, edit and soft-deactivate via exact POST/PUT bodies', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabRules') }))
    const panel = screen.getByRole('tabpanel', { name: t('tabRules') })

    fireEvent.click(within(panel).getByRole('button', { name: t('createRuleButton') }))
    let dialog = await screen.findByRole('dialog', { name: t('createRuleDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('ruleNameLabel')), { target: { value: '拾金不昧' } })
    fireEvent.change(within(dialog).getByLabelText(t('ruleCategoryLabel')), { target: { value: 'behavior' } })
    fireEvent.change(within(dialog).getByLabelText(t('rulePointsLabel')), { target: { value: '20' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/points/rules', {
      name: '拾金不昧',
      description: null,
      category: 'behavior',
      points: 20,
      condition_type: 'manual',
      condition_value: null,
    }))
    await screen.findByText('拾金不昧')

    fireEvent.click(within(panel).getByRole('button', { name: tc('edit') }))
    dialog = await screen.findByRole('dialog', { name: t('editRuleDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('rulePointsLabel')), { target: { value: '15' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))
    await waitFor(() => {
      const editCall = putSpy.mock.calls.find((c) => c[0] === '/points/rules/5')
      expect(editCall?.[1]).toMatchObject({ name: '课堂积极发言', points: 15, is_active: true })
    })

    fireEvent.click(within(panel).getByRole('button', { name: t('deactivateRuleButton') }))
    await waitFor(() => expect(putSpy).toHaveBeenCalledWith('/points/rules/5', { is_active: false }))
    await waitFor(() => expect(within(panel).queryByText('课堂积极发言')).toBeNull())
  })

  it('performs admin item create, edit and soft-deactivate via exact POST/PUT bodies', async () => {
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabShop') }))
    const panel = screen.getByRole('tabpanel', { name: t('tabShop') })

    fireEvent.click(within(panel).getByRole('button', { name: t('createItemButton') }))
    let dialog = await screen.findByRole('dialog', { name: t('createItemDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('itemNameLabel')), { target: { value: '表扬信' } })
    fireEvent.change(within(dialog).getByLabelText(t('itemTypeLabel')), { target: { value: 'virtual' } })
    fireEvent.change(within(dialog).getByLabelText(t('itemPointsCostLabel')), { target: { value: '30' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith('/points/items', {
      name: '表扬信',
      description: null,
      item_type: 'virtual',
      points_cost: 30,
      stock: -1,
      image_url: null,
    }))
    await screen.findByText('表扬信')

    const card7 = screen.getByTestId('shop-item-7')
    fireEvent.click(within(card7).getByRole('button', { name: tc('edit') }))
    dialog = await screen.findByRole('dialog', { name: t('editItemDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('itemStockLabel')), { target: { value: '6' } })
    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))
    await waitFor(() => {
      const editCall = putSpy.mock.calls.find((c) => c[0] === '/points/items/7')
      expect(editCall?.[1]).toMatchObject({ stock: 6 })
    })
    await waitFor(() => expect(within(screen.getByTestId('shop-item-7')).getByText(t('stockCount', { count: 6 }))).toBeInTheDocument())

    fireEvent.click(within(screen.getByTestId('shop-item-7')).getByRole('button', { name: t('deactivateItemButton') }))
    await waitFor(() => expect(putSpy).toHaveBeenCalledWith('/points/items/7', { is_active: false }))
    await waitFor(() => expect(screen.queryByTestId('shop-item-7')).toBeNull())
  })

  it('renders backend 403 detail inline for ranking errors without component toast.error', async () => {
    rankingGetError = { response: { status: 403, data: { detail: '无权查看该班级的积分排行' } } }
    renderWithProviders(<PointsPage />, { route: '/points' })
    const alert = await screen.findByTestId('points-page-error')
    expect(alert).toHaveTextContent('无权查看该班级的积分排行')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('navigates from /points to /points-display with class_id query and display loads that class ranking', async () => {
    renderWithProviders(
      <>
        <Routes>
          <Route path="/points" element={<PointsPage />} />
          <Route path="/points-display" element={<PointsDisplayPage />} />
        </Routes>
        <LocationProbe />
      </>,
      { route: '/points' },
    )
    await screen.findByText('张三')
    fireEvent.change(screen.getByLabelText(t('classFilterLabel')), { target: { value: '2' } })
    await waitFor(() => expect(rankingParamsList().at(-1)).toEqual({ limit: 50, class_id: 2 }))

    fireEvent.click(screen.getByRole('button', { name: t('openDisplayButton') }))
    await screen.findByTestId('display-ranking-table')
    expect(screen.getByTestId('location-probe').textContent).toBe('/points-display?class_id=2')
    await waitFor(() => {
      expect(rankingParamsList().some((p) => p.class_id === 2 && p.limit === 20)).toBe(true)
    })
  })

  it('derives selectedRule from visibleRules when filtering category and disables toolbar on empty filter', async () => {
    rules = [
      {
        id: 5,
        name: '考勤规则A',
        description: '考勤加分',
        category: 'attendance',
        points: 10,
        condition_type: 'manual',
        condition_value: null,
        is_active: true,
        created_at: '2026-12-01T08:00:00',
      },
      {
        id: 6,
        name: '成绩规则B',
        description: '成绩加分',
        category: 'score',
        points: 20,
        condition_type: 'manual',
        condition_value: null,
        is_active: true,
        created_at: '2026-12-01T08:00:00',
      },
    ]
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabRules') }))
    const panel = screen.getByRole('tabpanel', { name: t('tabRules') })
    await within(panel).findByText('考勤规则A')

    fireEvent.change(within(panel).getByLabelText(t('categoryFilterLabel')), {
      target: { value: 'score' },
    })
    const rowB = within(panel).getByText('成绩规则B').closest('tr')
    expect(rowB).not.toBeNull()
    expect(rowB).toHaveClass('bg-muted/60')
    expect(within(panel).queryByText('考勤规则A')).toBeNull()

    fireEvent.click(within(panel).getByRole('button', { name: t('grantPointsButton') }))
    const dialog = await screen.findByRole('dialog', { name: t('addPointsDialogTitle') })
    expect(
      (within(dialog).getByLabelText(t('pointsAmountLabel')) as HTMLInputElement).value,
    ).toBe('20')
    expect(
      (within(dialog).getByLabelText(t('pointsReasonLabel')) as HTMLInputElement).value,
    ).toBe('成绩规则B')
    fireEvent.click(within(dialog).getByRole('button', { name: tc('cancel') }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: t('addPointsDialogTitle') })).toBeNull(),
    )

    fireEvent.change(within(panel).getByLabelText(t('categoryFilterLabel')), {
      target: { value: 'competition' },
    })
    await within(panel).findByText(t('emptyRules'))
    expect(within(panel).getByRole('button', { name: t('grantPointsButton') })).toBeDisabled()
    expect(within(panel).getByRole('button', { name: tc('edit') })).toBeDisabled()
    expect(within(panel).getByRole('button', { name: t('deactivateRuleButton') })).toBeDisabled()
  })

  it('converges exchangePage to valid page after confirming last pending item on page 2', async () => {
    exchanges = Array.from({ length: 21 }, (_, idx) => ({
      id: idx + 1,
      student_id: 11,
      item_id: 7,
      points_spent: 50,
      quantity: 1,
      status: 'pending',
      exchange_time: '2026-12-20T10:00:00',
      pickup_time: null,
      operator_name: '王老师',
      remark: null,
      student_name: '张三',
      item_name: '精美笔记本',
    }))
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabExchanges') }))
    const panel = screen.getByRole('tabpanel', { name: t('tabExchanges') })

    fireEvent.change(within(panel).getByLabelText(t('exchangeStatusFilterLabel')), {
      target: { value: 'pending' },
    })
    await waitFor(() => {
      expect(
        within(panel).getAllByRole('button', { name: t('completeExchangeButton') }),
      ).toHaveLength(20)
    })

    fireEvent.click(within(panel).getByRole('button', { name: tc('next') }))
    await waitFor(() => {
      expect(
        within(panel).getAllByRole('button', { name: t('completeExchangeButton') }),
      ).toHaveLength(1)
    })
    const exchangeCallsBefore = getSpy.mock.calls.filter((c) => c[0] === '/points/exchanges')
      .length
    fireEvent.click(
      within(panel).getAllByRole('button', { name: t('completeExchangeButton') })[0],
    )
    await waitFor(() => expect(putSpy).toHaveBeenCalledTimes(1))

    await waitFor(() => {
      const exCalls = getSpy.mock.calls.filter((c) => c[0] === '/points/exchanges')
      expect(exCalls.length).toBeGreaterThan(exchangeCallsBefore)
      const lastParams = (exCalls.at(-1)?.[1] as { params: Record<string, unknown> }).params
      expect(lastParams).toEqual({ page: 1, page_size: 20, status: 'pending' })
      expect(
        within(panel).getAllByRole('button', { name: t('completeExchangeButton') }),
      ).toHaveLength(20)
    })
  })

  it('ignores stale initial slow ranking response after class filter changes (seq + mounted guards, single mount fetch)', async () => {
    let resolveSlowRank!: (rows: unknown[]) => void
    const slowRankGate = new Promise<unknown[]>((resolve) => {
      resolveSlowRank = resolve
    })
    const defaultGet = getSpy.getMockImplementation()!
    let firstRankingDeferred = false
    getSpy.mockImplementation((url: string, config?: unknown) => {
      if (url === '/points/ranking' && !firstRankingDeferred) {
        firstRankingDeferred = true
        return slowRankGate as never
      }
      return defaultGet(url, config as never) as never
    })

    renderWithProviders(<PointsPage />, { route: '/points' })
    await waitFor(() => expect(rankingParamsList().length).toBeGreaterThanOrEqual(1))
    await waitFor(() =>
      expect((screen.getByLabelText(t('classFilterLabel')) as HTMLSelectElement).options.length).toBe(3),
    )
    // Bootstrap must not also request ranking/exchanges on mount.
    expect(rankingParamsList()).toHaveLength(1)
    expect(
      getSpy.mock.calls.filter((c) => c[0] === '/points/exchanges'),
    ).toHaveLength(1)

    fireEvent.change(screen.getByLabelText(t('classFilterLabel')), { target: { value: '2' } })
    await screen.findByText('李四')
    expect(screen.queryByText('张三')).toBeNull()

    await act(async () => {
      resolveSlowRank([
        { student_id: 11, student_name: '张三', class_name: '初一1班', total_points: 120, rank: 1 },
        { student_id: 12, student_name: '李四', class_name: '初一2班', total_points: 95, rank: 2 },
      ])
      await slowRankGate
      for (let i = 0; i < 15; i += 1) await Promise.resolve()
    })

    expect(screen.queryByText('张三')).toBeNull()
    expect(screen.getByText('李四')).toBeInTheDocument()
    expect((screen.getByLabelText(t('classFilterLabel')) as HTMLSelectElement).value).toBe('2')
  })

  it('ExchangeDialog shows dash total and no insufficient-points warning for invalid or empty quantity', async () => {
    accounts[11].available_points = 30
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabShop') }))
    const card = await screen.findByTestId('shop-item-7')
    fireEvent.click(within(card).getByRole('button', { name: t('exchangeButton') }))

    const dialog = await screen.findByRole('dialog', { name: t('exchangeDialogTitle') })
    fireEvent.change(within(dialog).getByLabelText(t('exchangeStudentLabel')), {
      target: { value: '11' },
    })
    await within(dialog).findByText(
      t('insufficientPointsHint', { available: 30, required: 50 }),
    )

    const qtyInput = within(dialog).getByLabelText(t('exchangeQuantityLabel'))
    fireEvent.change(qtyInput, { target: { value: '0' } })
    expect(
      within(dialog).getByText(`${t('exchangeTotalCostLabel')}: —`),
    ).toBeInTheDocument()
    expect(within(dialog).queryAllByRole('alert')).toHaveLength(0)

    fireEvent.change(qtyInput, { target: { value: '' } })
    expect(
      within(dialog).getByText(`${t('exchangeTotalCostLabel')}: —`),
    ).toBeInTheDocument()
    expect(within(dialog).queryAllByRole('alert')).toHaveLength(0)

    fireEvent.click(within(dialog).getByRole('button', { name: t('exchangeSubmitButton') }))
    await within(dialog).findByText(t('errorQuantityInvalid'))
    expect(postSpy.mock.calls.filter((c) => c[0] === '/points/exchange')).toHaveLength(0)
  })

  it('RuleFormDialog renders non-preset category option matching controlled state and PUT value', async () => {
    rules.push({
      id: 20,
      name: '自定义类别规则',
      description: null,
      category: 'custom',
      points: 5,
      condition_type: 'manual',
      condition_value: null,
      is_active: true,
      created_at: '2026-12-01T08:00:00',
    })
    renderWithProviders(<PointsPage />, { route: '/points' })
    await screen.findByText('张三')
    fireEvent.click(screen.getByRole('tab', { name: t('tabRules') }))
    const panel = screen.getByRole('tabpanel', { name: t('tabRules') })
    const customRow = (await within(panel).findByText('自定义类别规则')).closest('tr')
    expect(customRow).not.toBeNull()
    fireEvent.click(customRow as HTMLElement)

    fireEvent.click(within(panel).getByRole('button', { name: tc('edit') }))
    const dialog = await screen.findByRole('dialog', { name: t('editRuleDialogTitle') })
    const select = within(dialog).getByLabelText(t('ruleCategoryLabel')) as HTMLSelectElement
    expect(select.value).toBe('custom')
    expect(select.selectedOptions[0]?.textContent).toBe('custom')

    fireEvent.click(within(dialog).getByRole('button', { name: tc('save') }))
    await waitFor(() =>
      expect(putSpy).toHaveBeenCalledWith(
        '/points/rules/20',
        expect.objectContaining({ category: 'custom', points: 5 }),
      ),
    )
  })
})
