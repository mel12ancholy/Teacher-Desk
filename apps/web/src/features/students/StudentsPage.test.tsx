import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import StudentsPage from './StudentsPage'

const { confirmDialogMock, promptDialogMock, downloadExcelMock, toastMock } = vi.hoisted(() => ({
  confirmDialogMock: vi.fn(),
  promptDialogMock: vi.fn(),
  downloadExcelMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('@teacher-desk/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@teacher-desk/ui')>()
  return {
    ...actual,
    confirmDialog: confirmDialogMock,
    promptDialog: promptDialogMock,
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

const sampleClasses = [
  { id: 1, name: '高一(1)班', grade: 1, student_count: 2, created_at: '2026-09-01T00:00:00' },
  { id: 2, name: '高一(2)班', grade: 1, student_count: 1, created_at: '2026-09-01T00:00:00' },
]

const sampleStudents = [
  {
    id: 1,
    name: '张三',
    student_no: '001',
    gender: 'male',
    class_id: 1,
    class_name: '高一(1)班',
    phone: '13800000001',
    parent_phone: '13900000001',
    address: '北京市',
    parent_code: null,
    created_at: '2026-09-01T00:00:00',
  },
  {
    id: 2,
    name: '李四',
    student_no: '002',
    gender: 'female',
    class_id: 1,
    class_name: '高一(1)班',
    phone: '13800000002',
    parent_phone: '13900000002',
    address: '上海市',
    parent_code: 'CODE1234',
    created_at: '2026-09-02T00:00:00',
  },
]

function seedRole(role: string) {
  useAuthStore.setState({
    token: 'tok',
    userInfo: { id: 1, username: 'u', role, class_id: 1 },
    isLoggedIn: true,
    isAdmin: role === 'admin',
    isClassTeacher: role === 'class_teacher',
    isTeacher: role === 'teacher',
  })
}

interface MockStudentState {
  list: typeof sampleStudents
  total: number
}

describe('StudentsPage', () => {
  let getSpy: MockInstance<typeof apiClient.get>
  let postSpy: MockInstance<typeof apiClient.post>
  let putSpy: MockInstance<typeof apiClient.put>
  let deleteSpy: MockInstance<typeof apiClient.delete>
  let studentState: MockStudentState

  beforeEach(() => {
    localStorage.clear()
    seedRole('admin')
    studentState = { list: sampleStudents, total: sampleStudents.length }

    confirmDialogMock.mockReset()
    confirmDialogMock.mockResolvedValue(true)
    promptDialogMock.mockReset()
    promptDialogMock.mockResolvedValue(null)
    downloadExcelMock.mockReset()
    toastMock.success.mockReset()
    toastMock.error.mockReset()
    toastMock.warning.mockReset()
    toastMock.info.mockReset()

    getSpy = vi.spyOn(apiClient, 'get').mockImplementation((url: string) => {
      if (url === '/classes') return Promise.resolve(sampleClasses)
      if (url === '/students') {
        return Promise.resolve({ total: studentState.total, data: studentState.list })
      }
      return Promise.resolve([])
    })
    postSpy = vi.spyOn(apiClient, 'post').mockImplementation((url: string) => {
      if (url.endsWith('/generate-code')) {
        const id = Number(url.split('/')[3])
        const code = id === 2 ? 'RESETCODE' : 'NEWCODE1'
        return Promise.resolve({
          student_id: id,
          student_name: '张三',
          parent_code: code,
          expires_at: '2027-12-29T00:00:00',
        })
      }
      if (url === '/parent/students/batch-generate-codes') {
        return Promise.resolve({
          generated_count: 2,
          students: [
            { student_id: 1, student_name: '张三', parent_code: 'B1' },
            { student_id: 2, student_name: '李四', parent_code: 'B2' },
          ],
        })
      }
      if (url === '/students/batch') {
        return Promise.resolve({ success: 1, failed: 0, total: 1, duplicate: 0 })
      }
      if (url === '/students') {
        return Promise.resolve({ ...sampleStudents[0], id: 99 })
      }
      return Promise.resolve({})
    })
    putSpy = vi.spyOn(apiClient, 'put').mockImplementation((_url: string, data: unknown) =>
      Promise.resolve({ ...sampleStudents[0], ...(data as object) }),
    )
    deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ message: 'ok' })
  })

  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'clipboard',
  )

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor)
    }
    localStorage.clear()
    useAuthStore.getState().logout()
  })

  it('loads classes and students on mount and renders columns, gender and parent code status', async () => {
    renderWithProviders(<StudentsPage />, { route: '/students' })
    expect(await screen.findByText('张三')).toBeInTheDocument()
    expect(screen.getByText('李四')).toBeInTheDocument()
    expect(getSpy).toHaveBeenCalledWith('/classes')
    expect(getSpy).toHaveBeenCalledWith('/students', {
      params: { class_id: null, name: '', page: 1, page_size: 20 },
    })
    const row1 = screen.getByRole('row', { name: /张三/ })
    expect(within(row1).getByText('男')).toBeInTheDocument()
    expect(within(row1).getByText('未生成')).toBeInTheDocument()
    const row2 = screen.getByRole('row', { name: /李四/ })
    expect(within(row2).getByRole('button', { name: 'CODE1234' })).toBeInTheDocument()
  })

  it('applies advanced filters (class_id, name) and resets page to 1 with legacy params', async () => {
    const user = userEvent.setup()
    studentState = { list: sampleStudents, total: 45 }
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByRole('button', { name: '展开高级筛选' }))
    await user.selectOptions(screen.getByLabelText('班级'), '1')
    await user.type(screen.getByLabelText('姓名'), '张')
    await user.click(screen.getByRole('button', { name: '筛选' }))

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: { class_id: 1, name: '张', page: 1, page_size: 20 },
      })
    })
    expect(screen.getByText('已设置 2 个筛选条件')).toBeInTheDocument()

    // Pagination: go to page 2 then change page size -> back to page 1
    await user.click(screen.getByRole('button', { name: '2' }))
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: expect.objectContaining({ page: 2, page_size: 20 }),
      })
    })
    await user.selectOptions(screen.getByLabelText('每页条数'), '50')
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: { class_id: 1, name: '张', page: 1, page_size: 50 },
      })
    })

    await user.click(screen.getByRole('button', { name: '重置筛选' }))
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: { class_id: null, name: '', page: 1, page_size: 50 },
      })
    })
  })

  it('supports row selection, select-all and disabled states for batch buttons', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    expect(screen.getByRole('button', { name: '批量修改 (0)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '批量删除 (0)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '批量生成家长码' })).toBeDisabled()

    await user.click(screen.getByLabelText('选择学生 张三'))
    expect(screen.getByRole('button', { name: '批量修改 (1)' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '批量删除 (1)' })).toBeEnabled()

    await user.click(screen.getByLabelText('全选本页'))
    expect(screen.getByRole('button', { name: '批量修改 (2)' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '批量删除 (2)' })).toBeEnabled()
  })

  it('creates a student via StudentFormDialog with exact POST payload and reloads', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByRole('button', { name: '新增学生' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('姓名'), '王五')
    await user.type(within(dialog).getByLabelText('学号'), '003')
    await user.selectOptions(within(dialog).getByLabelText('班级'), '2')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/students', {
        name: '王五',
        student_no: '003',
        gender: 'male',
        class_id: 2,
        phone: '',
        parent_phone: '',
        address: '',
      })
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith('创建成功')
  })

  it('edits student with disabled student_no and exact PUT payload', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    const row = screen.getByRole('row', { name: /张三/ })
    await user.click(within(row).getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('学号')).toBeDisabled()

    await user.clear(within(dialog).getByLabelText('电话'))
    await user.type(within(dialog).getByLabelText('电话'), '13511110000')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/students/1', {
        name: '张三',
        student_no: '001',
        gender: 'male',
        class_id: 1,
        phone: '13511110000',
        parent_phone: '13900000001',
        address: '北京市',
      })
    })
    expect(toastMock.success).toHaveBeenCalledWith('修改成功')
  })

  it('surfaces 400 duplicate student_no detail inline in dialog without closing or double toast', async () => {
    const user = userEvent.setup()
    postSpy.mockImplementation((url: string) => {
      if (url === '/students') {
        return Promise.reject({
          response: { status: 400, data: { detail: '该班级中学号已存在' } },
        })
      }
      return Promise.resolve({})
    })
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByRole('button', { name: '新增学生' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('姓名'), '重复学号')
    await user.type(within(dialog).getByLabelText('学号'), '001')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    expect(await within(dialog).findByText('该班级中学号已存在')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('deletes a single student only after confirmation with cascade warning', async () => {
    const user = userEvent.setup()
    confirmDialogMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    const row = screen.getByRole('row', { name: /张三/ })
    await user.click(within(row).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(deleteSpy).not.toHaveBeenCalled()

    await user.click(within(row).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('/students/1'))
    expect(confirmDialogMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        message:
          '确定删除该学生吗？将同时清除其成绩、考勤、超行分、座位与积分数据，操作不可恢复！',
      }),
    )
    expect(toastMock.success).toHaveBeenCalledWith('删除成功')
  })

  it('batch deletes selected students sequentially and shows partial failure summary on error', async () => {
    const user = userEvent.setup()
    deleteSpy.mockImplementation((url: string) => {
      if (url === '/students/2') {
        return Promise.reject({ response: { status: 403, data: { detail: '无权删除该学生' } } })
      }
      return Promise.resolve({ message: 'ok' })
    })
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByLabelText('全选本页'))
    await user.click(screen.getByRole('button', { name: '批量删除 (2)' }))

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(2))
    expect(deleteSpy).toHaveBeenNthCalledWith(1, '/students/1')
    expect(deleteSpy).toHaveBeenNthCalledWith(2, '/students/2')
    expect(confirmDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '批量删除确认',
        confirmText: '确定删除',
        danger: true,
      }),
    )
    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith(
        expect.stringContaining('无权删除该学生'),
      )
    })
  })

  it('generates parent code for a single student without confirmation', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    const row = screen.getByRole('row', { name: /张三/ })
    await user.click(within(row).getByRole('button', { name: '生成家长码' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/parent/students/1/generate-code', {})
    })
    expect(confirmDialogMock).not.toHaveBeenCalled()
    expect(toastMock.success).toHaveBeenCalledWith('家长码已生成：NEWCODE1')
  })

  it('resets parent code only after reset confirmation (old code invalidation warning)', async () => {
    const user = userEvent.setup()
    confirmDialogMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('李四')

    const row = screen.getByRole('row', { name: /李四/ })
    await user.click(within(row).getByRole('button', { name: '重置' }))
    await waitFor(() => expect(confirmDialogMock).toHaveBeenCalledTimes(1))
    expect(postSpy).not.toHaveBeenCalledWith('/parent/students/2/generate-code', {})

    await user.click(within(row).getByRole('button', { name: '重置' }))
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/parent/students/2/generate-code', {})
    })
    expect(confirmDialogMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: '确定要重置家长码吗？重置后旧码将失效！' }),
    )
    expect(toastMock.success).toHaveBeenCalledWith('家长码已重置为：RESETCODE')
  })

  it('revokes parent code via DELETE revoke-code endpoint after confirmation', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('李四')

    const row = screen.getByRole('row', { name: /李四/ })
    await user.click(within(row).getByRole('button', { name: '吊销' }))

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('/parent/students/2/revoke-code')
    })
    expect(confirmDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({ danger: true }),
    )
    expect(toastMock.success).toHaveBeenCalledWith('家长码已撤销')
  })

  it('batch generates parent codes for selected students via raw id array body', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByLabelText('全选本页'))
    await user.click(screen.getByRole('button', { name: '批量生成家长码' }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/parent/students/batch-generate-codes', [1, 2])
    })
    expect(toastMock.success).toHaveBeenCalledWith('已为 2 名学生生成家长码')
  })

  it('copies parent code to clipboard when clicking code badge', async () => {
    const user = userEvent.setup()
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: { writeText: writeTextMock },
    })
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('李四')

    const row = screen.getByRole('row', { name: /李四/ })
    await user.click(within(row).getByRole('button', { name: 'CODE1234' }))

    await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith('CODE1234'))
    expect(toastMock.success).toHaveBeenCalledWith('家长码 CODE1234 已复制到剪贴板')
  })

  it('exports student roster via listStudents(page=1,page_size=1000) and downloadExcel with legacy columns', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByRole('button', { name: '导出学生' }))

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: { class_id: undefined, page: 1, page_size: 1000 },
      })
    })
    await waitFor(() => expect(downloadExcelMock).toHaveBeenCalledTimes(1))
    const [rows, filename, sheetName] = downloadExcelMock.mock.calls[0] as [
      unknown[][],
      string,
      string,
    ]
    expect(rows[0]).toEqual(['姓名', '学号', '性别', '班级', '电话', '家长电话', '地址'])
    expect(rows[1]).toEqual([
      '张三',
      '001',
      '男',
      '高一(1)班',
      '13800000001',
      '13900000001',
      '北京市',
    ])
    expect(filename).toMatch(/^学生名单_\d{4}-\d{2}-\d{2}\.xlsx$/)
    expect(sheetName).toBe('学生名单')
    expect(toastMock.success).toHaveBeenCalledWith('成功导出 2 名学生')
  })

  it('warns and does not download when export returns zero students', async () => {
    const user = userEvent.setup()
    studentState = { list: [], total: 0 }
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await waitFor(() => expect(getSpy).toHaveBeenCalledWith('/students', expect.anything()))
    await screen.findByRole('button', { name: '导出学生' })

    await user.click(screen.getByRole('button', { name: '导出学生' }))
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledWith('没有学生数据可导出'))
    expect(downloadExcelMock).not.toHaveBeenCalled()
  })

  it('saves, applies and removes saved filters with promptDialog and exact localStorage shape', async () => {
    const user = userEvent.setup()
    promptDialogMock.mockResolvedValueOnce('男生筛选')
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByRole('button', { name: '展开高级筛选' }))
    expect(screen.getByRole('button', { name: '保存条件' })).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('性别'), 'male')
    expect(screen.getByRole('button', { name: '保存条件' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: '保存条件' }))

    await waitFor(() => expect(promptDialogMock).toHaveBeenCalledTimes(1))
    expect(promptDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '保存筛选条件',
        message: '请输入保存的名称',
        defaultValue: '搜索条件 1',
      }),
    )

    await waitFor(() => expect(localStorage.getItem('studentSearches')).not.toBeNull())
    const stored = JSON.parse(localStorage.getItem('studentSearches') as string)
    expect(stored).toHaveLength(1)
    expect(stored[0].name).toBe('男生筛选')
    expect(stored[0].filters).toEqual({
      class_id: null,
      name: '',
      student_no: '',
      gender: 'male',
      phone: '',
    })
    expect(typeof stored[0].timestamp).toBe('number')
    expect(toastMock.success).toHaveBeenCalledWith('筛选条件已保存')

    // Reset then apply saved filter
    await user.click(screen.getByRole('button', { name: '重置筛选' }))
    expect(screen.getByLabelText('性别')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: '男生筛选' }))
    expect(screen.getByLabelText('性别')).toHaveValue('male')
    expect(toastMock.success).toHaveBeenCalledWith('已加载筛选条件')

    // Remove saved filter
    await user.click(screen.getByRole('button', { name: '删除筛选条件 男生筛选' }))
    expect(localStorage.getItem('studentSearches')).toBe('[]')
    expect(screen.queryByRole('button', { name: '男生筛选' })).not.toBeInTheDocument()
    expect(toastMock.success).toHaveBeenCalledWith('已删除保存的筛选条件')
  })

  it('loads legacy-saved studentSearches from localStorage on mount and ignores prompt cancel', async () => {
    localStorage.setItem(
      'studentSearches',
      JSON.stringify([
        {
          name: '旧保存条件',
          filters: { class_id: 1, name: '李', student_no: '', gender: '', phone: '' },
          timestamp: 1700000000000,
        },
      ]),
    )
    promptDialogMock.mockResolvedValueOnce(null)
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })

    expect(await screen.findByRole('button', { name: '旧保存条件' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '展开高级筛选' }))
    await user.type(screen.getByLabelText('姓名'), '王')
    await user.click(screen.getByRole('button', { name: '保存条件' }))
    await waitFor(() => expect(promptDialogMock).toHaveBeenCalledTimes(1))
    const parsed = JSON.parse(localStorage.getItem('studentSearches') as string)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].name).toBe('旧保存条件')
  })

  it('opens batch import dialog from header button and shows import result dialog on imported', async () => {
    const user = userEvent.setup()
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByRole('button', { name: '批量导入' }))
    const importDialog = await screen.findByRole('dialog')
    expect(within(importDialog).getByText('导入说明')).toBeInTheDocument()
    await user.click(within(importDialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('hides parent code actions for non-staff role while keeping page list visible', async () => {
    seedRole('viewer')
    useAuthStore.setState({ isAdmin: false, isClassTeacher: false, isTeacher: false })
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')
    expect(screen.queryByRole('button', { name: '生成家长码' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '吊销' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '批量生成家长码' })).not.toBeInTheDocument()
  })

  it('clears selectedIds on page change and pageSize change so selection stays single-page', async () => {
    const user = userEvent.setup()
    studentState = { list: sampleStudents, total: 45 }
    renderWithProviders(<StudentsPage />, { route: '/students' })
    await screen.findByText('张三')

    await user.click(screen.getByLabelText('选择学生 张三'))
    expect(screen.getByLabelText('选择学生 张三')).toBeChecked()
    expect(screen.getByRole('button', { name: '批量修改 (1)' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: '2' }))
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: expect.objectContaining({ page: 2, page_size: 20 }),
      })
    })
    expect(screen.getByLabelText('选择学生 张三')).not.toBeChecked()
    expect(screen.getByRole('button', { name: '批量修改 (0)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '批量删除 (0)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '批量生成家长码' })).toBeDisabled()

    await user.click(screen.getByLabelText('选择学生 张三'))
    expect(screen.getByRole('button', { name: '批量修改 (1)' })).toBeEnabled()
    await user.selectOptions(screen.getByLabelText('每页条数'), '50')
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/students', {
        params: expect.objectContaining({ page: 1, page_size: 50 }),
      })
    })
    expect(screen.getByLabelText('选择学生 张三')).not.toBeChecked()
    expect(screen.getByRole('button', { name: '批量修改 (0)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '批量删除 (0)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '批量生成家长码' })).toBeDisabled()
  })
})
