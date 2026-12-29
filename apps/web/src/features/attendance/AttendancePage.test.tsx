import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AxiosRequestConfig } from 'axios'
import * as XLSX from 'xlsx'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import { resetEChartsMock } from '../../../../../tests/frontend/echarts-mock'
import AttendancePage from './AttendancePage'
import { extractDateKey, formatYearMonth, getMonthRange } from './calendar'
import type { AttendanceRecord } from './types'

const { confirmDialogMock, toastMock, downloadExcelMock } = vi.hoisted(() => ({
  confirmDialogMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  downloadExcelMock: vi.fn(),
}))

vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))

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

const GBK_CSV_HEX =
  'd1a7bac52cc8d5c6da2cd7b4ccac2cb1b8d7a20d0a3030312c323032362d31322d30332cc7ebbcd92cb2a1bcd90d0a3030322c323032362d31322d30342cc8b1c7da2c0d0a'

function hexToUint8Array(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

const sampleClasses = [
  { id: 1, name: '七(1)班', grade: 7, student_count: 2 },
  { id: 2, name: '七(2)班', grade: 7, student_count: 1 },
]

const sampleStudents = [
  { id: 11, name: '张三', student_no: '001', class_id: 1, class_name: '七(1)班' },
  { id: 12, name: '李四', student_no: '002', class_id: 1, class_name: '七(1)班' },
  { id: 21, name: '王五', student_no: '003', class_id: 2, class_name: '七(2)班' },
]

const currentMonth = formatYearMonth(new Date())
const dayA = `${currentMonth}-10`
const dayB = `${currentMonth}-11`

let allAttendance: AttendanceRecord[] = []

function makeRecord(id: number, classId: number, studentId: number, name: string, date: string, status: string): AttendanceRecord {
  return {
    id,
    student_id: studentId,
    class_id: classId,
    student_name: name,
    date: `${date}T00:00:00`,
    status,
    remark: '',
    class_name: null,
  }
}

function seedRole(role: string | null): void {
  useAuthStore.setState({
    token: role ? 'tok' : '',
    userInfo: role ? { id: 1, username: 'u', role, class_id: role === 'admin' ? null : 1 } : null,
    isLoggedIn: Boolean(role),
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
  })
}

function defaultGetImplementation(url: string, config?: AxiosRequestConfig): unknown {
  const params = (config?.params ?? {}) as Record<string, unknown>
  if (url === '/classes') return sampleClasses
  if (url === '/students') return { total: sampleStudents.length, data: sampleStudents }
  if (url === '/attendance') {
    let rows = allAttendance.filter((r) => Boolean(r.class_id))
    if (params.class_id) rows = rows.filter((r) => r.class_id === Number(params.class_id))
    if (params.student_id) rows = rows.filter((r) => r.student_id === Number(params.student_id))
    if (params.status) rows = rows.filter((r) => r.status === params.status)
    if (params.start_date) rows = rows.filter((r) => extractDateKey(r.date) >= String(params.start_date).slice(0, 10))
    if (params.end_date) rows = rows.filter((r) => extractDateKey(r.date) <= String(params.end_date).slice(0, 10))
    const page = Number(params.page ?? 1)
    const pageSize = Number(params.page_size ?? 20)
    const start = (page - 1) * pageSize
    return { total: rows.length, data: rows.slice(start, start + pageSize) }
  }
  return []
}

async function selectClassFilterOne(): Promise<void> {
  const classSelect = screen.getByLabelText('班级筛选')
  await within(classSelect).findByRole('option', { name: '七(1)班' })
  await act(async () => {
    fireEvent.change(classSelect, { target: { value: '1' } })
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
}

type AdapterHandler = (config: AxiosRequestConfig) => { status: number; data: unknown } | Promise<{ status: number; data: unknown }>

function installRealAdapter(handler: AdapterHandler): void {
  const adapter = async (config: AxiosRequestConfig) => {
    const result = await handler(config)
    return {
      data: result.data,
      status: result.status,
      statusText: result.status >= 200 && result.status < 300 ? 'OK' : 'Error',
      headers: {},
      config: { ...config, headers: config.headers ?? {} } as never,
    }
  }
  apiClient.instance.defaults.adapter = adapter as unknown as AxiosRequestConfig['adapter']
}

function getListCalls(getSpy: MockInstance<typeof apiClient.get>) {
  return getSpy.mock.calls.filter(
    ([url, cfg]) => url === '/attendance' && Number((cfg?.params as Record<string, unknown> | undefined)?.page_size ?? 0) < 10000,
  )
}

function monthlyCardValue(title: string): string {
  const titleNode = screen
    .getAllByText(title)
    .find((el) => el.classList.contains('text-base')) as HTMLElement
  const card = titleNode.closest('div.rounded-lg') as HTMLElement
  return card.querySelector('.text-2xl')?.textContent ?? ''
}

describe('AttendancePage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>
  let originalAdapter: unknown

  beforeEach(() => {
    seedRole('admin')
    allAttendance = [
      makeRecord(1, 1, 11, '张三', dayA, 'present'),
      makeRecord(2, 1, 12, '李四', dayA, 'present'),
      makeRecord(3, 2, 21, '王五', dayA, 'late'),
      makeRecord(4, 1, 12, '李四', dayB, 'absent'),
    ]
    confirmDialogMock.mockReset()
    confirmDialogMock.mockResolvedValue(true)
    downloadExcelMock.mockReset()
    for (const fn of Object.values(toastMock)) fn.mockReset()

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string, config?: AxiosRequestConfig) => defaultGetImplementation(url, config) as never)
    postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: 2, failed: 0, errors: [] } as never)
    putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ id: 1 } as never)
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' } as never)
    originalAdapter = apiClient.instance.defaults.adapter
  })

  afterEach(async () => {
    // Flush trailing async handler continuations and refetches inside act before unmounting.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    cleanup()
    apiClient.instance.defaults.adapter = originalAdapter as never
    vi.restoreAllMocks()
    resetEChartsMock()
    useAuthStore.setState({
      token: '',
      userInfo: null,
      isLoggedIn: false,
      isAdmin: false,
      isClassTeacher: false,
      isTeacher: false,
    })
  })

  it('renders calendar by default with exact current-month day count and status badges', async () => {
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    const monthRange = getMonthRange(currentMonth)
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance', {
        params: { page: 1, page_size: 10000, start_date: monthRange.start_date, end_date: monthRange.end_date },
      }),
    )

    const expectedDays = Number(monthRange.end_date.slice(-2))
    const dayButtons = screen.getAllByRole('button', { name: /^日期 \d{4}-\d{2}-\d{2}$/ })
    expect(dayButtons).toHaveLength(expectedDays)

    const dayBtn = screen.getByRole('button', { name: `日期 ${dayA}` })
    await waitFor(() => {
      expect(within(dayBtn).getByText('出勤 2')).toBeInTheDocument()
    })
    expect(within(dayBtn).getByText('迟到 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '日历视图' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows leap February (29 days) and non-leap February (28 days) when month filter changes', async () => {
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await screen.findAllByRole('button', { name: /^日期 \d{4}-\d{2}-\d{2}$/ })

    fireEvent.change(screen.getByLabelText('月份筛选'), { target: { value: '2024-02' } })
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^日期 \d{4}-\d{2}-\d{2}$/ })).toHaveLength(29),
    )

    fireEvent.change(screen.getByLabelText('月份筛选'), { target: { value: '2023-02' } })
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^日期 \d{4}-\d{2}-\d{2}$/ })).toHaveLength(28),
    )

    // Prev month navigation from 2023-02 goes to 2023-01 (31 days).
    fireEvent.click(screen.getByRole('button', { name: '上一月' }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^日期 2023-01-\d{2}$/ })).toHaveLength(31),
    )
  })

  it('warns when opening a day without class selected, then opens DayDialog after choosing class', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    const dayBtn = await screen.findByRole('button', { name: `日期 ${dayA}` })
    await user.click(dayBtn)
    expect(toastMock.warning).toHaveBeenCalledWith('请先选择班级')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('班级筛选'), { target: { value: '1' } })
    await user.click(screen.getByRole('button', { name: `日期 ${dayA}` }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('录入当日考勤')).toBeInTheDocument()
    expect(within(dialog).getByText(`${dayA} 的考勤记录`)).toBeInTheDocument()
  })

  it('switches to list view with 1-based pagination and passes exact pagination params', async () => {
    const user = userEvent.setup()
    allAttendance = Array.from({ length: 25 }, (_, idx) =>
      makeRecord(idx + 1, 1, 11, '张三', dayA, 'present'),
    )
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await user.click(screen.getByRole('button', { name: '列表视图' }))

    await screen.findByRole('table')
    expect(getSpy).toHaveBeenCalledWith('/attendance', { params: { page: 1, page_size: 20 } })
    expect(screen.getAllByRole('row')).toHaveLength(21)

    await user.click(screen.getByRole('button', { name: /下一页/ }))
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance', { params: { page: 2, page_size: 20 } }),
    )
    expect(screen.getByRole('button', { name: '列表视图' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('resets page to 1 and queries exact backend params on class/student/status/date filter changes', async () => {
    const user = userEvent.setup()
    allAttendance = Array.from({ length: 35 }, (_, idx) =>
      makeRecord(idx + 1, idx % 2 === 0 ? 1 : 2, idx % 2 === 0 ? 11 : 21, '学生', dayA, idx % 3 === 0 ? 'late' : 'present'),
    )
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await user.click(screen.getByRole('button', { name: '列表视图' }))
    await screen.findByRole('table')

    fireEvent.change(screen.getByLabelText('每页条数'), { target: { value: '10' } })
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance', { params: { page: 1, page_size: 10 } }),
    )
    await user.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => expect(getListCalls(getSpy).at(-1)?.[1]?.params).toMatchObject({ page: 2, page_size: 10 }))

    fireEvent.change(screen.getByLabelText('状态筛选'), { target: { value: 'late' } })
    await waitFor(() =>
      expect(getListCalls(getSpy).at(-1)?.[1]?.params).toEqual({ status: 'late', page: 1, page_size: 10 }),
    )

    fireEvent.change(screen.getByLabelText('班级筛选'), { target: { value: '1' } })
    await waitFor(() =>
      expect(getListCalls(getSpy).at(-1)?.[1]?.params).toEqual({ class_id: 1, status: 'late', page: 1, page_size: 10 }),
    )

    fireEvent.change(screen.getByLabelText('学生筛选'), { target: { value: '11' } })
    await waitFor(() =>
      expect(getListCalls(getSpy).at(-1)?.[1]?.params).toEqual({
        class_id: 1,
        student_id: 11,
        status: 'late',
        page: 1,
        page_size: 10,
      }),
    )

    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2026-12-31' } })
    await waitFor(() =>
      expect(getListCalls(getSpy).at(-1)?.[1]?.params).toEqual({
        class_id: 1,
        student_id: 11,
        status: 'late',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        page: 1,
        page_size: 10,
      }),
    )

    await user.click(screen.getByRole('button', { name: '重置' }))
    await waitFor(() =>
      expect(getListCalls(getSpy).at(-1)?.[1]?.params).toEqual({ page: 1, page_size: 10 }),
    )
  })

  it('opens create FormDialog from header and edit FormDialog from row action', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await user.click(screen.getByRole('button', { name: '列表视图' }))
    await screen.findByRole('table')

    await user.click(screen.getByRole('button', { name: '录入考勤' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('录入考勤')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const firstRow = screen.getAllByRole('row')[1]
    await user.click(within(firstRow).getByRole('button', { name: '编辑' }))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('编辑考勤')).toBeInTheDocument()
  })

  it('asks delete confirmation, skips DELETE on cancel and deletes + refreshes on confirm', async () => {
    const user = userEvent.setup()
    confirmDialogMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await user.click(screen.getByRole('button', { name: '列表视图' }))
    await screen.findByRole('table')

    const firstRow = screen.getAllByRole('row')[1]
    await user.click(within(firstRow).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(confirmDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '确定删除该考勤记录吗?',
        danger: true,
      }),
    )
    expect(deleteSpy).not.toHaveBeenCalled()

    await user.click(within(firstRow).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/attendance/1'))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('删除成功'))
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('shows inline detail on list load 400 and lets global interceptor toast exactly once', async () => {
    getSpy.mockRestore()
    postSpy.mockRestore()
    putSpy.mockRestore()
    deleteSpy.mockRestore()
    installRealAdapter((config) => {
      if (config.url === '/classes') return { status: 200, data: sampleClasses }
      if (config.url === '/students') return { status: 200, data: { total: sampleStudents.length, data: sampleStudents } }
      if (config.url === '/attendance') {
        return Promise.reject({
          message: 'Request failed with status code 400',
          config,
          response: { status: 400, data: { detail: '无权访问该班级' }, statusText: 'Bad Request', headers: {}, config },
        })
      }
      return { status: 200, data: {} }
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await screen.findByText('无权访问该班级')
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1))
    expect(toastMock.error).toHaveBeenCalledWith('无权访问该班级')
  })

  it('delete failure with real HTTP interceptor: 400 shows detail and toasts once; network failure shows localized inline text, never Network Error', async () => {
    const user = userEvent.setup()
    getSpy.mockRestore()
    postSpy.mockRestore()
    putSpy.mockRestore()
    deleteSpy.mockRestore()
    let deleteMode: '400' | 'network' = '400'
    installRealAdapter((config) => {
      if (config.url === '/classes') return { status: 200, data: sampleClasses }
      if (config.url === '/students') return { status: 200, data: { total: sampleStudents.length, data: sampleStudents } }
      if (config.method === 'delete' && typeof config.url === 'string' && config.url.startsWith('/attendance/')) {
        if (deleteMode === 'network') {
          return Promise.reject({ message: 'Network Error', config })
        }
        return Promise.reject({
          message: 'Request failed with status code 403',
          config,
          response: { status: 403, data: { detail: '无权删除该考勤记录' }, statusText: 'Forbidden', headers: {}, config },
        })
      }
      if (config.url === '/attendance') {
        return { status: 200, data: { total: allAttendance.length, data: allAttendance } }
      }
      return { status: 200, data: {} }
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await user.click(screen.getByRole('button', { name: '列表视图' }))
    const table = await screen.findByRole('table')
    const firstRow = within(table).getAllByRole('row')[1]

    await user.click(within(firstRow).getByRole('button', { name: '删除' }))
    await screen.findByText('无权删除该考勤记录')
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1))
    expect(toastMock.error).toHaveBeenCalledWith('无权删除该考勤记录')
    expect(toastMock.success).not.toHaveBeenCalled()

    deleteMode = 'network'
    toastMock.error.mockClear()
    await user.click(within(firstRow).getByRole('button', { name: '删除' }))
    await screen.findByText('删除失败')
    expect(screen.queryByText('Network Error')).not.toBeInTheDocument()
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1))
    expect(toastMock.error).toHaveBeenCalledWith('网络错误，请检查网络连接后重试')
  })

  it('enforces role permissions: non-staff sees permission notice and no management buttons; all 3 staff roles see them', async () => {
    seedRole('student')
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    expect(await screen.findByText('当前账号角色无权管理考勤，请联系管理员或班主任。')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '批量设置' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '录入考勤' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '导出考勤' })).not.toBeInTheDocument()
    cleanup()

    for (const role of ['admin', 'class_teacher', 'teacher']) {
      seedRole(role)
      renderWithProviders(<AttendancePage />, { route: '/attendance' })
      expect(await screen.findByRole('button', { name: '批量设置' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '录入考勤' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Excel导入' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '考勤分析' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '导出考勤' })).toBeInTheDocument()
      cleanup()
    }
  })

  it('renders Empty state in list when no records and still renders full month grid in calendar', async () => {
    const user = userEvent.setup()
    allAttendance = []
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    const monthRange = getMonthRange(currentMonth)
    const expectedDays = Number(monthRange.end_date.slice(-2))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^日期 \d{4}-\d{2}-\d{2}$/ })).toHaveLength(expectedDays),
    )

    await user.click(screen.getByRole('button', { name: '列表视图' }))
    expect(await screen.findByText('暂无考勤记录')).toBeInTheDocument()
    expect(screen.getByText('暂无考勤记录').closest('div')).toBeTruthy()
  })

  it('imports UTF-8 CSV preserving leading-zero 001 and GBK CSV headers via JSON /attendance/batch after class selected', async () => {
    const csv = '学号,日期,状态,备注\r\n001,2026-12-01,迟到,堵车\r\n002,2026-12-02,出勤,\r\n'
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await screen.findByRole('button', { name: 'Excel导入' })
    const fileInput = screen.getByLabelText('导入考勤文件')

    // Without class selected -> pure frontend warning, no POST.
    fireEvent.change(fileInput, { target: { files: [new File([csv], 'a.csv')] } })
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledWith('请先选择班级'))
    expect(postSpy).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('班级筛选'), { target: { value: '1' } })
    toastMock.success.mockClear()

    fireEvent.change(screen.getByLabelText('导入考勤文件'), {
      target: { files: [new File([csv], 'utf8.csv', { type: 'text/csv' })] },
    })
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
        attendances: [
          { student_no: '001', class_id: 1, date: '2026-12-01', status: 'late', remark: '堵车' },
          { student_no: '002', class_id: 1, date: '2026-12-02', status: 'present', remark: '' },
        ],
      }),
    )
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('成功导入 2 条考勤记录'))
    expect(toastMock.success).toHaveBeenCalledTimes(1)
    expect(toastMock.error).not.toHaveBeenCalled()

    // Real GBK bytes import
    postSpy.mockClear()
    const gbkBytes = hexToUint8Array(GBK_CSV_HEX)
    fireEvent.change(screen.getByLabelText('导入考勤文件'), {
      target: { files: [new File([gbkBytes.buffer as ArrayBuffer], 'gbk.csv', { type: 'text/csv' })] },
    })
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
        attendances: [
          { student_no: '001', class_id: 1, date: '2026-12-03', status: 'leave', remark: '病假' },
          { student_no: '002', class_id: 1, date: '2026-12-04', status: 'absent', remark: '' },
        ],
      }),
    )
  })

  it('imports real .xlsx file through shared readExcelRows and posts mapped JSON payload', async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['学号', '日期', '状态', '备注'],
      ['001', '2026-12-05', '缺勤', '未请假'],
    ])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
    const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('导入考勤文件'), {
        target: {
          files: [new File([bytes], 'import.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })],
        },
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
      attendances: [
        { student_no: '001', class_id: 1, date: '2026-12-05', status: 'absent', remark: '未请假' },
      ],
    })
  })

  it('shows partial import failure counts and backend error lines with single warning toast and refresh', async () => {
    postSpy.mockResolvedValueOnce({ success: 1, failed: 1, errors: ['第2行: 学号 099 在该班级不存在'] } as never)
    const csv = '学号,日期,状态\r\n001,2026-12-01,出勤\r\n099,2026-12-01,出勤\r\n'
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()
    const callsBefore = getSpy.mock.calls.filter(([u]) => u === '/attendance').length

    await act(async () => {
      fireEvent.change(screen.getByLabelText('导入考勤文件'), { target: { files: [new File([csv], 'part.csv')] } })
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(screen.getByText('第 3 行（学号 099）：学号 099 在该班级不存在')).toBeInTheDocument()
    expect(screen.getByText('导入结果：成功 1 条，失败 1 条，跳过 0 行')).toBeInTheDocument()
    expect(toastMock.warning).toHaveBeenCalledWith('导入完成：成功 1 条，未导入 1 条')
    expect(toastMock.warning).toHaveBeenCalledTimes(1)
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    const callsAfter = getSpy.mock.calls.filter(([u]) => u === '/attendance').length
    expect(callsAfter).toBeGreaterThan(callsBefore)
  })

  it('import HTTP 400 failure via real adapter shows inline detail and global toast.error only once', async () => {
    const user = userEvent.setup()
    getSpy.mockRestore()
    postSpy.mockRestore()
    putSpy.mockRestore()
    deleteSpy.mockRestore()
    installRealAdapter((config) => {
      if (config.url === '/classes') return { status: 200, data: sampleClasses }
      if (config.url === '/students') return { status: 200, data: { total: sampleStudents.length, data: sampleStudents } }
      if (config.url === '/attendance/batch') {
        return Promise.reject({
          message: 'Request failed with status code 403',
          config,
          response: { status: 403, data: { detail: '导入权限不足' }, statusText: 'Forbidden', headers: {}, config },
        })
      }
      return { status: 200, data: { total: allAttendance.length, data: allAttendance } }
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()
    const csv = '学号,日期,状态\r\n001,2026-12-01,出勤\r\n'
    fireEvent.change(screen.getByLabelText('导入考勤文件'), { target: { files: [new File([csv], 'a.csv')] } })
    await screen.findByText('导入权限不足')
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1))
    expect(toastMock.error).toHaveBeenCalledWith('导入权限不足')
    expect(toastMock.success).not.toHaveBeenCalled()
    void user
  })

  it('exports attendance via downloadExcel with legacy columns, Chinese statuses, sheet and filename', async () => {
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '导出考勤' }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    expect(downloadExcelMock).toHaveBeenCalledTimes(1)
    expect(getSpy).toHaveBeenCalledWith('/attendance', { params: { page_size: 1000, class_id: 1 } })
    const [rows, filename, sheetName] = downloadExcelMock.mock.calls[0] as [unknown[][], string, string]
    expect(sheetName).toBe('考勤记录')
    expect(filename).toMatch(/^考勤记录_\d{4}-\d{2}-\d{2}\.xlsx$/)
    expect(rows[0]).toEqual(['学生姓名', '班级', '日期', '考勤状态', '备注'])
    expect(rows).toHaveLength(4)
    expect(rows[1][0]).toBe('张三')
    expect(rows[1][2]).toBe(dayA)
    expect(rows[1][3]).toBe('出勤')
    expect(rows[3][3]).toBe('缺勤')
    expect(toastMock.success).toHaveBeenCalledWith('成功导出 3 条考勤记录')
  })

  it('warns on exporting empty dataset without calling downloadExcel', async () => {
    const user = userEvent.setup()
    allAttendance = []
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await user.click(screen.getByRole('button', { name: '导出考勤' }))
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledWith('没有考勤数据可导出'))
    expect(downloadExcelMock).not.toHaveBeenCalled()
  })

  it('opens AnalysisDialog from header', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await user.click(screen.getByRole('button', { name: '考勤分析' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('考勤分析')).toBeInTheDocument()
    expect(within(dialog).getByRole('tab', { name: '考勤统计' })).toBeInTheDocument()
    expect(within(dialog).getByRole('tab', { name: '班级统计' })).toBeInTheDocument()
    expect(within(dialog).getByRole('tab', { name: '学生统计' })).toBeInTheDocument()
  })

  it('clears student_id on class filter change and resets student select DOM value in list and calendar (I4)', async () => {
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    const classSelect = screen.getByLabelText('班级筛选')
    await within(classSelect).findByRole('option', { name: '七(1)班' })
    const studentSelect = screen.getByLabelText('学生筛选') as HTMLSelectElement
    await within(studentSelect).findByRole('option', { name: '张三' })

    fireEvent.change(classSelect, { target: { value: '1' } })
    fireEvent.change(studentSelect, { target: { value: '11' } })
    await waitFor(() => expect(studentSelect.value).toBe('11'))

    fireEvent.click(screen.getByRole('button', { name: '列表视图' }))
    await screen.findByRole('table')
    fireEvent.change(classSelect, { target: { value: '2' } })
    await waitFor(() => {
      const lastParams = getListCalls(getSpy).at(-1)?.[1]?.params as Record<string, unknown>
      expect(lastParams.class_id).toBe(2)
      expect(lastParams.student_id).toBeUndefined()
    })
    expect((screen.getByLabelText('学生筛选') as HTMLSelectElement).value).toBe('')

    // Repeat in calendar view: switch class 2 -> class 1 + student 11 -> class 2.
    fireEvent.click(screen.getByRole('button', { name: '日历视图' }))
    fireEvent.change(classSelect, { target: { value: '1' } })
    await waitFor(() =>
      expect(screen.getByLabelText('学生筛选')).toBeTruthy(),
    )
    await within(screen.getByLabelText('学生筛选')).findByRole('option', { name: '张三' })
    fireEvent.change(screen.getByLabelText('学生筛选'), { target: { value: '11' } })
    await waitFor(() =>
      expect((screen.getByLabelText('学生筛选') as HTMLSelectElement).value).toBe('11'),
    )
    fireEvent.change(classSelect, { target: { value: '2' } })
    await waitFor(() => {
      const calCalls = getSpy.mock.calls.filter(
        ([u, cfg]) => u === '/attendance' && Number((cfg?.params as Record<string, unknown>)?.page_size) === 10000,
      )
      const lastParams = calCalls.at(-1)?.[1]?.params as Record<string, unknown>
      expect(lastParams.class_id).toBe(2)
      expect(lastParams.student_id).toBeUndefined()
    })
    expect((screen.getByLabelText('学生筛选') as HTMLSelectElement).value).toBe('')
  })

  it('binds 6 monthly cards to backend class stats unaffected by status filter and refreshed in list view (I3)', async () => {
    const monthRange = getMonthRange(currentMonth)
    getSpy.mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
      const params = ((config?.params ?? {}) as Record<string, unknown>)
      if (url === '/attendance/statistics/class/1') {
        return { total: 10, present: 8, absent: 2, late: 0, leave: 0, attendance_rate: 80 } as never
      }
      if (url === '/attendance/statistics/class/2') {
        return { total: 6, present: 3, absent: 3, late: 0, leave: 0, attendance_rate: 50 } as never
      }
      return defaultGetImplementation(url, config) as never
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()
    await waitFor(() => expect(monthlyCardValue('本月应到')).toBe('10'))
    expect(monthlyCardValue('出勤率')).toBe('80%')
    expect(monthlyCardValue('缺勤')).toBe('2')

    fireEvent.change(screen.getByLabelText('状态筛选'), { target: { value: 'absent' } })
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance', {
        params: expect.objectContaining({ status: 'absent', page_size: 10000 }),
      }),
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(monthlyCardValue('本月应到')).toBe('10')
    expect(monthlyCardValue('出勤率')).toBe('80%')
    const statsCalls = getSpy.mock.calls.filter(([u]) => String(u).startsWith('/attendance/statistics/class/'))
    expect(statsCalls.length).toBeGreaterThan(0)
    for (const [, cfg] of statsCalls) {
      expect(cfg?.params).toEqual({ start_date: monthRange.start_date, end_date: monthRange.end_date })
    }

    // List view class change also refreshes the 6 cards (not tied to calendarRecords/viewMode).
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }))
    await screen.findByRole('table')
    fireEvent.change(screen.getByLabelText('班级筛选'), { target: { value: '2' } })
    await waitFor(() => expect(monthlyCardValue('本月应到')).toBe('6'))
    expect(monthlyCardValue('出勤率')).toBe('50%')
  })

  it('loads dedicated up-to-1000 cross-month dataset for Analysis first 4 tabs ignoring status filter (I3)', async () => {
    getSpy.mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
      const params = ((config?.params ?? {}) as Record<string, unknown>)
      if (url === '/attendance' && Number(params.page_size) === 1000 && !('start_date' in params)) {
        if (params.class_id === 2) {
          return {
            total: 2,
            data: [
              makeRecord(901, 2, 21, '王五', '2026-12-30', 'absent'),
              makeRecord(902, 2, 21, '王五', '2027-01-02', 'absent'),
            ],
          } as never
        }
        return {
          total: 1,
          data: [makeRecord(900, 1, 11, '张三', '2026-12-01', 'present')],
        } as never
      }
      return defaultGetImplementation(url, config) as never
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    const classSelect = screen.getByLabelText('班级筛选')
    await within(classSelect).findByRole('option', { name: '七(2)班' })
    fireEvent.change(classSelect, { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('状态筛选'), { target: { value: 'absent' } })

    fireEvent.click(screen.getByRole('button', { name: '考勤分析' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance', {
        params: { page_size: 1000, class_id: 2 },
      }),
    )
    expect(
      within(dialog).getByText(/基于当前班级筛选最近最多 1000 条考勤记录/),
    ).toBeInTheDocument()

    // Cross-month absences (2026-12-30 and 2027-01-02, 3 days apart) count as consecutive absence.
    await waitFor(() => {
      const metricLabel = within(dialog).getByText('连续缺勤学生')
      expect(metricLabel.parentElement?.querySelector('.text-xl')?.textContent).toBe('1')
    })

    // Switching page class filter and reopening refreshes Analysis dataset for the new class.
    const closeButtons = within(dialog).getAllByRole('button', { name: '关闭' })
    fireEvent.click(closeButtons[closeButtons.length - 1])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.change(classSelect, { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: '考勤分析' }))
    await screen.findByRole('dialog')
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith('/attendance', {
        params: { page_size: 1000, class_id: 1 },
      }),
    )
  })

  it('dedupes same-student same-day import rows before POST with separate merge notice (I2)', async () => {
    postSpy.mockResolvedValueOnce({ success: 2, failed: 0, errors: [] } as never)
    const csv =
      '学号,日期,状态,备注\r\n001,2026/12/3,出勤,首行备注\r\n001,2026-12-03,请假,末行覆盖\r\n002,2026-12-03,出勤,\r\n'
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()

    await act(async () => {
      fireEvent.change(screen.getByLabelText('导入考勤文件'), {
        target: { files: [new File([csv], 'dedup.csv')] },
      })
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
      attendances: [
        { student_no: '001', class_id: 1, date: '2026-12-03', status: 'leave', remark: '末行覆盖' },
        { student_no: '002', class_id: 1, date: '2026-12-03', status: 'present', remark: '' },
      ],
    })
    expect(
      screen.getByText('已合并 1 条同学生同日期的重复记录（保留最后一条）'),
    ).toBeInTheDocument()
  })

  it('maps backend 第N行 errors to physical Excel rows and lists global errors separately (M2)', async () => {
    postSpy.mockResolvedValueOnce({
      success: 0,
      failed: 1,
      errors: ['第1行: 学号 099 在该班级不存在', '数据库错误，本次批量设置已回滚，未写入任何记录'],
    } as never)
    const csv = '学号,日期,状态\r\n001,2026-12-03,非法状态\r\n099,2026-12-03,出勤\r\n'
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()

    await act(async () => {
      fireEvent.change(screen.getByLabelText('导入考勤文件'), {
        target: { files: [new File([csv], 'mixed.csv')] },
      })
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(postSpy).toHaveBeenCalledWith('/attendance/batch', {
      attendances: [{ student_no: '099', class_id: 1, date: '2026-12-03', status: 'present', remark: '' }],
    })
    expect(screen.getByText('第 3 行（学号 099）：学号 099 在该班级不存在')).toBeInTheDocument()
    expect(screen.getByText('第 2 行：状态无法识别，已跳过')).toBeInTheDocument()
    expect(screen.queryByText(/第\s*1\s*行（学号 099）/)).not.toBeInTheDocument()
    expect(screen.queryByText('第1行: 学号 099 在该班级不存在')).not.toBeInTheDocument()
    expect(screen.getByText('数据库错误，本次批量设置已回滚，未写入任何记录')).toBeInTheDocument()
  })

  it('skips POST when every row is invalid and lists all skip reasons with physical row numbers (M2)', async () => {
    const csv = '学号,日期,状态\r\n,2026-12-03,出勤\r\n001,2026-02-30,出勤\r\n'
    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()

    await act(async () => {
      fireEvent.change(screen.getByLabelText('导入考勤文件'), {
        target: { files: [new File([csv], 'allskip.csv')] },
      })
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    expect(postSpy).not.toHaveBeenCalled()
    expect(screen.getByText('没有有效的考勤数据')).toBeInTheDocument()
    expect(screen.getByText('第 2 行：缺少学号，已跳过')).toBeInTheDocument()
    expect(screen.getByText('第 3 行：日期无效，已跳过')).toBeInTheDocument()
  })

  it('returns to valid page 1 and keeps pagination when last item of page 2 is deleted (M3)', async () => {
    const mutable = Array.from({ length: 21 }, (_, idx) =>
      makeRecord(idx + 1, 1, 11, '张三', dayA, 'present'),
    )
    getSpy.mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
      if (url === '/classes') return sampleClasses as never
      if (url === '/students') return { total: sampleStudents.length, data: sampleStudents } as never
      if (url === '/attendance') {
        const params = ((config?.params ?? {}) as Record<string, unknown>)
        const p = Number(params.page ?? 1)
        const ps = Number(params.page_size ?? 20)
        const start = (p - 1) * ps
        return { total: mutable.length, data: mutable.slice(start, start + ps) } as never
      }
      return [] as never
    })
    deleteSpy.mockImplementation(async () => {
      mutable.pop()
      return { message: 'ok' } as never
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }))
    await screen.findByRole('table')
    expect(screen.getAllByRole('row')).toHaveLength(21)

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(2))

    const lastRow = screen.getAllByRole('row')[1]
    fireEvent.click(within(lastRow).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(1))

    await waitFor(() => {
      const lastParams = getListCalls(getSpy).at(-1)?.[1]?.params as Record<string, unknown>
      expect(lastParams.page).toBe(1)
    })
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(21))
    expect(screen.getByText('共 20 条')).toBeInTheDocument()
    expect(screen.getByLabelText('每页条数')).toBeInTheDocument()
  })

  it('clears calendar error Alert on next-month navigation once new query starts/succeeds (M4)', async () => {
    let shouldFail = true
    getSpy.mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
      if (url === '/attendance' && shouldFail) {
        throw { response: { status: 400, data: { detail: '日历数据加载异常' } } }
      }
      return defaultGetImplementation(url, config) as never
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    expect(await screen.findByText('日历数据加载异常')).toBeInTheDocument()

    shouldFail = false
    fireEvent.click(screen.getByRole('button', { name: '下一月' }))
    await waitFor(() => expect(screen.queryByText('日历数据加载异常')).not.toBeInTheDocument())
  })

  it('hides old class calendar badges while new class calendar request is pending (M4)', async () => {
    let resolveClass2: ((value: unknown) => void) | null = null
    let hangClass2 = false
    getSpy.mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
      const params = ((config?.params ?? {}) as Record<string, unknown>)
      if (url === '/attendance' && params.class_id === 2 && Number(params.page_size) === 10000 && hangClass2) {
        return new Promise((resolve) => {
          resolveClass2 = resolve
        }) as never
      }
      return defaultGetImplementation(url, config) as never
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    await selectClassFilterOne()
    const dayBtnA = screen.getByRole('button', { name: `日期 ${dayA}` })
    await waitFor(() => expect(within(dayBtnA).getByText('出勤 2')).toBeInTheDocument())
    expect(screen.getByText('缺勤 1')).toBeInTheDocument()

    hangClass2 = true
    fireEvent.change(screen.getByLabelText('班级筛选'), { target: { value: '2' } })
    await waitFor(() => {
      expect(screen.queryByText('出勤 2')).not.toBeInTheDocument()
      expect(screen.queryByText('缺勤 1')).not.toBeInTheDocument()
    })

    await act(async () => {
      resolveClass2?.({ total: 1, data: [allAttendance.find((r) => r.class_id === 2)] })
      await Promise.resolve()
    })
    await waitFor(() => expect(within(screen.getByRole('button', { name: `日期 ${dayA}` })).getByText('迟到 1')).toBeInTheDocument())
  })

  it('shows failure state with retry button inside list Card when list request fails (M4)', async () => {
    let listFail = true
    getSpy.mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
      const params = ((config?.params ?? {}) as Record<string, unknown>)
      if (url === '/attendance' && Number(params.page_size) < 10000 && listFail) {
        throw { response: { status: 500, data: { detail: '列表服务暂时不可用' } } }
      }
      return defaultGetImplementation(url, config) as never
    })

    renderWithProviders(<AttendancePage />, { route: '/attendance' })
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }))
    expect(await screen.findByText('列表服务暂时不可用')).toBeInTheDocument()

    listFail = false
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await screen.findByRole('table')
    await waitFor(() => expect(screen.queryByText('列表服务暂时不可用')).not.toBeInTheDocument())
  })
})
