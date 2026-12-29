import type { AxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from '@teacher-desk/ui'
import { apiClient } from '@web/app/apiClient'
import { useAuthStore } from '@web/app/authStore'
import { renderWithProviders } from '../../../../../tests/frontend/setup'
import zhSubjects from '../../../../../packages/i18n/src/locales/zh-CN/subjects.json'
import enSubjects from '../../../../../packages/i18n/src/locales/en-US/subjects.json'
import zhCommon from '../../../../../packages/i18n/src/locales/zh-CN/common.json'
import SubjectsPage from './SubjectsPage'
import { invalidateClassSubjectsCache } from './useClassSubjects'

interface SubjectRow {
  id: number
  name: string
  teacher_id: number | null
  full_score: number
}

interface ClassRow {
  id: number
  name: string
  grade: number
  created_at: string
  student_count: number
}

interface TeacherRow {
  id: number
  teacher_name: string
  course: string
  phone: string
  employment_status: string
  created_at: string
  updated_at: string
}

interface ClassSubjectRow {
  id: number
  class_id: number
  class_name: string
  subject_id: number
  subject_name: string
  teacher_id: number | null
  teacher_name: string | null
  teacher_phone: string | null
  is_teaching: boolean
  is_score_related: boolean
  created_at: string
}

interface ExamScoreRow {
  id: number
  subject_id: number
  subject_name: string
  exam_type: string
  full_score: number
}

function formatTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '')
}

function seedRole(role: 'admin' | 'teacher', classId: number | null = null) {
  localStorage.setItem('token', `tok-${role}`)
  useAuthStore.setState({ token: `tok-${role}` })
  useAuthStore.getState().setUserInfo({
    id: role === 'admin' ? 1 : 20,
    username: role === 'admin' ? 'admin' : 'teacher',
    real_name: role === 'admin' ? '管理员' : '教师',
    role,
    class_id: classId,
  })
}

function buildFixtures() {
  const classes: ClassRow[] = [
    { id: 1, name: '七年级1班', grade: 7, created_at: '2025-09-01T00:00:00', student_count: 40 },
    { id: 2, name: '七年级2班', grade: 7, created_at: '2025-09-01T00:00:00', student_count: 38 },
  ]
  const subjects: SubjectRow[] = [
    { id: 10, name: '语文', teacher_id: null, full_score: 120 },
    { id: 20, name: '数学', teacher_id: null, full_score: 100 },
    { id: 30, name: '英语', teacher_id: null, full_score: 150 },
  ]
  const teachers: TeacherRow[] = [
    {
      id: 5,
      teacher_name: '张老师',
      course: '语文',
      phone: '13800000005',
      employment_status: '在职',
      created_at: '2025-01-01T00:00:00',
      updated_at: '2025-01-01T00:00:00',
    },
    {
      id: 6,
      teacher_name: '李老师',
      course: '数学',
      phone: '13800000006',
      employment_status: '在职',
      created_at: '2025-01-01T00:00:00',
      updated_at: '2025-01-01T00:00:00',
    },
    {
      id: 7,
      teacher_name: '离职教师',
      course: '英语',
      phone: '13800000007',
      employment_status: '离职',
      created_at: '2025-01-01T00:00:00',
      updated_at: '2025-01-01T00:00:00',
    },
  ]
  const csRows: ClassSubjectRow[] = [
    {
      id: 101,
      class_id: 1,
      class_name: '七年级1班',
      subject_id: 10,
      subject_name: '语文',
      teacher_id: 5,
      teacher_name: '张老师',
      teacher_phone: '13800000005',
      is_teaching: true,
      is_score_related: true,
      created_at: '2026-01-01T08:00:00',
    },
    {
      id: 102,
      class_id: 1,
      class_name: '七年级1班',
      subject_id: 20,
      subject_name: '数学',
      teacher_id: null,
      teacher_name: null,
      teacher_phone: null,
      is_teaching: false,
      is_score_related: true,
      created_at: '2026-01-02T08:00:00',
    },
    {
      id: 201,
      class_id: 2,
      class_name: '七年级2班',
      subject_id: 30,
      subject_name: '英语',
      teacher_id: 6,
      teacher_name: '李老师',
      teacher_phone: '13800000006',
      is_teaching: true,
      is_score_related: true,
      created_at: '2026-01-03T08:00:00',
    },
  ]
  const examScores: ExamScoreRow[] = [
    { id: 901, subject_id: 20, subject_name: '数学', exam_type: '模拟考试', full_score: 150 },
    { id: 902, subject_id: 10, subject_name: '语文', exam_type: '开学考', full_score: 80 },
  ]
  return { classes, subjects, teachers, csRows, examScores }
}

function installApiMocks(fixtures: ReturnType<typeof buildFixtures>) {
  const failures = new Map<string, { status: number; detail: string }>()
  let nextSubjectId = 100
  let nextCsId = 500
  let nextExamId = 950

  const maybeFail = (method: string, url: string) => {
    const fail = failures.get(`${method} ${url}`)
    if (fail) {
      throw { response: { status: fail.status, data: { detail: fail.detail } } }
    }
  }

  const getSpy = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
    maybeFail('GET', url)
    if (url === '/classes') return fixtures.classes.map((c) => ({ ...c })) as never
    if (url === '/subjects') return fixtures.subjects.map((s) => ({ ...s })) as never
    if (url === '/teachers') return fixtures.teachers.map((t) => ({ ...t })) as never
    if (url.startsWith('/subjects/class/')) {
      const classId = Number(url.split('/').pop())
      return fixtures.csRows.filter((r) => r.class_id === classId).map((r) => ({ ...r })) as never
    }
    if (url === '/subjects/exam-type-full-scores') {
      const subjectId = (config?.params as { subject_id?: number } | undefined)?.subject_id
      const list = subjectId != null
        ? fixtures.examScores.filter((r) => r.subject_id === subjectId)
        : fixtures.examScores
      return list.map((r) => ({ ...r })) as never
    }
    throw new Error(`Unexpected GET ${url}`)
  })

  const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async (url: string, body?: unknown) => {
    maybeFail('POST', url)
    const payload = (body ?? {}) as Record<string, unknown>
    if (url === '/subjects') {
      const created: SubjectRow = {
        id: nextSubjectId++,
        name: String(payload.name),
        teacher_id: null,
        full_score: Number(payload.full_score ?? 100),
      }
      fixtures.subjects.push(created)
      return { ...created } as never
    }
    if (url === '/subjects/class') {
      if (payload.teacher_id != null) {
        const teacher = fixtures.teachers.find((t) => t.id === Number(payload.teacher_id))
        if (!teacher || teacher.employment_status !== '在职') {
          throw { response: { status: 400, data: { detail: '只能选择在职教师' } } }
        }
      }
      if (payload.is_teaching === false && payload.teacher_id != null) {
        throw { response: { status: 400, data: { detail: '不授课时不能选择任课教师' } } }
      }
      const subject = fixtures.subjects.find((s) => s.id === Number(payload.subject_id))!
      const cls = fixtures.classes.find((c) => c.id === Number(payload.class_id))!
      const teacher = fixtures.teachers.find((t) => t.id === Number(payload.teacher_id))
      const created: ClassSubjectRow = {
        id: nextCsId++,
        class_id: cls.id,
        class_name: cls.name,
        subject_id: subject.id,
        subject_name: subject.name,
        teacher_id: teacher ? teacher.id : null,
        teacher_name: teacher ? teacher.teacher_name : null,
        teacher_phone: teacher ? teacher.phone : null,
        is_teaching: Boolean(payload.is_teaching),
        is_score_related: Boolean(payload.is_score_related),
        created_at: '2026-02-01T08:00:00',
      }
      fixtures.csRows.push(created)
      return { ...created } as never
    }
    if (url === '/subjects/exam-type-full-scores') {
      const subject = fixtures.subjects.find((s) => s.id === Number(payload.subject_id))!
      const existing = fixtures.examScores.find(
        (r) => r.subject_id === subject.id && r.exam_type === String(payload.exam_type),
      )
      if (existing) {
        existing.full_score = Number(payload.full_score)
        return { ...existing } as never
      }
      const created: ExamScoreRow = {
        id: nextExamId++,
        subject_id: subject.id,
        subject_name: subject.name,
        exam_type: String(payload.exam_type),
        full_score: Number(payload.full_score),
      }
      fixtures.examScores.push(created)
      return { ...created } as never
    }
    throw new Error(`Unexpected POST ${url}`)
  })

  const putSpy = vi.spyOn(apiClient, 'put').mockImplementation(async (url: string, body?: unknown) => {
    maybeFail('PUT', url)
    const payload = (body ?? {}) as Record<string, unknown>
    if (url.startsWith('/subjects/class/')) {
      const id = Number(url.split('/').pop())
      const row = fixtures.csRows.find((r) => r.id === id)!
      // Backend rule: any non-null teacher_id in body is validated for existence and active status.
      if (payload.teacher_id !== undefined && payload.teacher_id !== null) {
        const teacher = fixtures.teachers.find((t) => t.id === Number(payload.teacher_id))
        if (!teacher) {
          throw { response: { status: 400, data: { detail: '任课教师不存在' } } }
        }
        if (teacher.employment_status !== '在职') {
          throw { response: { status: 400, data: { detail: '只能选择在职教师' } } }
        }
      }
      const nextTeaching =
        payload.is_teaching !== undefined ? Boolean(payload.is_teaching) : row.is_teaching
      const nextTeacherId =
        payload.teacher_id != null ? Number(payload.teacher_id) : row.teacher_id
      const teacher =
        nextTeacherId != null
          ? fixtures.teachers.find((t) => t.id === nextTeacherId)
          : undefined
      row.is_teaching = nextTeaching
      if (payload.is_score_related !== undefined) {
        row.is_score_related = Boolean(payload.is_score_related)
      }
      row.teacher_id = nextTeaching ? (teacher ? teacher.id : null) : null
      row.teacher_name = row.teacher_id != null && teacher ? teacher.teacher_name : null
      row.teacher_phone = row.teacher_id != null && teacher ? teacher.phone : null
      return { ...row } as never
    }
    if (url.startsWith('/subjects/')) {
      const id = Number(url.split('/').pop())
      const row = fixtures.subjects.find((s) => s.id === id)!
      if (payload.name !== undefined) row.name = String(payload.name)
      if (payload.full_score !== undefined) row.full_score = Number(payload.full_score)
      for (const cs of fixtures.csRows) {
        if (cs.subject_id === id) cs.subject_name = row.name
      }
      return { ...row } as never
    }
    throw new Error(`Unexpected PUT ${url}`)
  })

  const deleteSpy = vi.spyOn(apiClient, 'delete').mockImplementation(async (url: string) => {
    maybeFail('DELETE', url)
    if (url.startsWith('/subjects/class/')) {
      const id = Number(url.split('/').pop())
      fixtures.csRows = fixtures.csRows.filter((r) => r.id !== id)
      return { message: 'ok' } as never
    }
    if (url.startsWith('/subjects/exam-type-full-scores/')) {
      const id = Number(url.split('/').pop())
      fixtures.examScores = fixtures.examScores.filter((r) => r.id !== id)
      return { message: 'ok' } as never
    }
    if (url.startsWith('/subjects/')) {
      const id = Number(url.split('/').pop())
      fixtures.subjects = fixtures.subjects.filter((s) => s.id !== id)
      return { message: 'ok' } as never
    }
    throw new Error(`Unexpected DELETE ${url}`)
  })

  return { getSpy, postSpy, putSpy, deleteSpy, failures }
}

function activePanel(): HTMLElement {
  return screen.getByRole('tabpanel')
}

async function flushAsync(ms = 25): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

describe('SubjectsPage', () => {
  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
    act(() => {
      invalidateClassSubjectsCache()
    })
    vi.spyOn(toast, 'success').mockImplementation(() => '')
    vi.spyOn(toast, 'error').mockImplementation(() => '')
    vi.spyOn(toast, 'warning').mockImplementation(() => '')
  })

  afterEach(async () => {
    await flushAsync(25)
    cleanup()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
    localStorage.clear()
  })

  it('renders three tabs and standard subjects for admin, lazy-loads exam type configs only on tab activation', async () => {
    seedRole('admin')
    const fx = buildFixtures()
    const { getSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()

    expect(screen.getByRole('tab', { name: zhSubjects.tabStandard })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: zhSubjects.tabClassSubjects })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: zhSubjects.tabExamFullScore })).toBeInTheDocument()

    const panel = activePanel()
    await within(panel).findByText('语文')
    expect(within(panel).getByText('120')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: zhSubjects.addStandardSubject })).toBeInTheDocument()
    expect(getSpy.mock.calls.some((c) => c[0] === '/subjects/exam-type-full-scores')).toBe(false)

    await user.click(screen.getByRole('tab', { name: zhSubjects.tabExamFullScore }))
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/subjects/exam-type-full-scores')
    })
  })

  it('creates a standard subject after client validation with default full_score 100', async () => {
    seedRole('admin')
    const fx = buildFixtures()
    const { postSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await within(activePanel()).findByText('语文')

    await user.click(within(activePanel()).getByRole('button', { name: zhSubjects.addStandardSubject }))
    const dialog = await screen.findByRole('dialog', { name: zhSubjects.addStandardSubject })

    const scoreInput = within(dialog).getByLabelText(zhSubjects.defaultFullScore)
    expect(scoreInput).toHaveValue('100')

    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    expect(await within(dialog).findByText(zhSubjects.subjectNameRequired)).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    await user.type(within(dialog).getByLabelText(zhSubjects.subjectName), '物理')
    await user.clear(scoreInput)
    await user.type(scoreInput, '150')
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/subjects', { name: '物理', full_score: 150 })
      expect(toast.success).toHaveBeenCalledWith(zhSubjects.standardSubjectCreated)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(await within(activePanel()).findByText('物理')).toBeInTheDocument()
  })

  it('edits a standard subject showing rename sync tip and sends PUT body', async () => {
    seedRole('admin')
    const fx = buildFixtures()
    const { putSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    const panel = activePanel()
    const row = await within(panel).findByRole('row', { name: /语文/ })

    await user.click(within(row).getByRole('button', { name: zhCommon.edit }))
    const dialog = await screen.findByRole('dialog', { name: zhSubjects.editStandardSubject })
    expect(within(dialog).getByText(zhSubjects.renameSyncTip)).toBeInTheDocument()

    const nameInput = within(dialog).getByLabelText(zhSubjects.subjectName)
    expect(nameInput).toHaveValue('语文')
    await user.clear(nameInput)
    await user.type(nameInput, '语文综合')
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/subjects/10', { name: '语文综合', full_score: 120 })
      expect(toast.success).toHaveBeenCalledWith(zhSubjects.renameSuccess)
    })
    await waitFor(() => {
      expect(within(activePanel()).getByText('语文综合')).toBeInTheDocument()
    })
  })

  it('handles standard subject delete cancel, 400 reference detail without duplicate toast, and confirmed success', async () => {
    seedRole('admin')
    const fx = buildFixtures()
    const { deleteSpy, failures } = installApiMocks(fx)
    const user = userEvent.setup()
    const detail = '该科目已有 12 条成绩数据引用，禁止删除以保护历史数据'

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await within(activePanel()).findByText('数学')

    // 1) Cancel does not call DELETE.
    let row = within(activePanel()).getByRole('row', { name: /数学/ })
    await user.click(within(row).getByRole('button', { name: zhCommon.delete }))
    let confirmBox = await screen.findByRole('dialog', { name: zhSubjects.deleteStandardSubjectTitle })
    expect(confirmBox).toHaveTextContent('数学')
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(deleteSpy).not.toHaveBeenCalled()

    // 2) Backend 400 detail shown inline; component never toasts error on API failure.
    failures.set('DELETE /subjects/20', { status: 400, detail })
    row = within(activePanel()).getByRole('row', { name: /数学/ })
    await user.click(within(row).getByRole('button', { name: zhCommon.delete }))
    confirmBox = await screen.findByRole('dialog', { name: zhSubjects.deleteStandardSubjectTitle })
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.delete }))
    expect(await screen.findByText(detail)).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()

    // 3) Successful delete of unreferenced subject.
    failures.delete('DELETE /subjects/20')
    row = within(activePanel()).getByRole('row', { name: /英语/ })
    await user.click(within(row).getByRole('button', { name: zhCommon.delete }))
    confirmBox = await screen.findByRole('dialog', { name: zhSubjects.deleteStandardSubjectTitle })
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.delete }))
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('/subjects/30')
      expect(toast.success).toHaveBeenCalledWith(zhSubjects.standardSubjectDeleted)
    })
  })

  it('selects own class by default on class tab and submits independent teaching / score-related switch payloads', async () => {
    seedRole('admin', 2)
    const fx = buildFixtures()
    const { getSpy, putSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await screen.findByRole('tab', { name: zhSubjects.tabClassSubjects })
    await user.click(screen.getByRole('tab', { name: zhSubjects.tabClassSubjects }))

    await waitFor(() => {
      expect((screen.getByLabelText(zhSubjects.classFilterLabel) as HTMLSelectElement).value).toBe('2')
    })
    expect(within(activePanel()).getByText('英语')).toBeInTheDocument()
    expect(getSpy).toHaveBeenCalledWith('/subjects/class/2')

    // Switch class filter to class 1 to test two independent switches.
    await user.selectOptions(screen.getByLabelText(zhSubjects.classFilterLabel), '1')
    await waitFor(() => {
      expect(within(activePanel()).getByRole('switch', {
        name: formatTemplate(zhSubjects.teachingSwitchLabel, { subject: '语文' }),
      })).toHaveAttribute('aria-checked', 'true')
    })

    const teachingSwitch = screen.getByRole('switch', {
      name: formatTemplate(zhSubjects.teachingSwitchLabel, { subject: '语文' }),
    })
    const scoreSwitch = screen.getByRole('switch', {
      name: formatTemplate(zhSubjects.scoreRelatedSwitchLabel, { subject: '语文' }),
    })
    expect(scoreSwitch).toHaveAttribute('aria-checked', 'true')

    await user.click(teachingSwitch)
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/subjects/class/101', {
        teacher_id: null,
        is_teaching: false,
        is_score_related: true,
      })
    })
    await waitFor(() => {
      expect(screen.getByRole('switch', {
        name: formatTemplate(zhSubjects.teachingSwitchLabel, { subject: '语文' }),
      })).toHaveAttribute('aria-checked', 'false')
    })
    expect(screen.getByRole('switch', {
      name: formatTemplate(zhSubjects.scoreRelatedSwitchLabel, { subject: '语文' }),
    })).toHaveAttribute('aria-checked', 'true')

    await user.click(screen.getByRole('switch', {
      name: formatTemplate(zhSubjects.scoreRelatedSwitchLabel, { subject: '语文' }),
    }))
    await waitFor(() => {
      // Score-related switch only submits is_score_related (never couples teacher_id / is_teaching).
      expect(putSpy).toHaveBeenLastCalledWith('/subjects/class/101', {
        is_score_related: false,
      })
    })
    await waitFor(() => {
      expect(screen.getByRole('switch', {
        name: formatTemplate(zhSubjects.scoreRelatedSwitchLabel, { subject: '语文' }),
      })).toHaveAttribute('aria-checked', 'false')
    })
    expect(putSpy).toHaveBeenCalledTimes(2)
  })

  it('changes inline active teacher without touching flags, omits empty option when teacher set, and labels empty option', async () => {
    seedRole('teacher', 1)
    const fx = buildFixtures()
    const { putSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await user.click(await screen.findByRole('tab', { name: zhSubjects.tabClassSubjects }))

    const teacherSelect = await within(activePanel()).findByRole('combobox', {
      name: formatTemplate(zhSubjects.teacherSelectLabel, { subject: '语文' }),
    }) as HTMLSelectElement
    const optionValues = within(teacherSelect).getAllByRole('option').map((o) => o.getAttribute('value'))
    // Row 101 already has teacher_id=5: no value="" option (avoids duplicate label with selected row.teacher_name).
    expect(optionValues).toEqual(['5', '6'])
    expect(new Set(optionValues).size).toBe(optionValues.length)

    // Row 102 has teacher_id=null: empty placeholder option uses fixed selectActiveTeacher text.
    const emptyTeacherSelect = within(activePanel()).getByRole('combobox', {
      name: formatTemplate(zhSubjects.teacherSelectLabel, { subject: '数学' }),
    }) as HTMLSelectElement
    const emptyOption = emptyTeacherSelect.querySelector('option[value=""]') as HTMLOptionElement
    expect(emptyOption).not.toBeNull()
    expect(emptyOption.textContent).toBe(zhSubjects.selectActiveTeacher)
    expect(emptyOption.disabled).toBe(false)

    await user.selectOptions(teacherSelect, '6')
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/subjects/class/101', {
        teacher_id: 6,
        is_teaching: true,
        is_score_related: true,
      })
    })
  })

  it('creates and edits class subjects via dialog with available-subject filter and teaching teacher rules', async () => {
    seedRole('teacher', 1)
    const fx = buildFixtures()
    const { postSpy, putSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await user.click(await screen.findByRole('tab', { name: zhSubjects.tabClassSubjects }))
    await within(activePanel()).findByRole('row', { name: /语文/ })

    await user.click(within(activePanel()).getByRole('button', { name: zhSubjects.addClassSubject }))
    const dialog = await screen.findByRole('dialog', { name: zhSubjects.addClassSubject })

    const subjectSelect = within(dialog).getByLabelText(zhSubjects.standardSubjectLabel) as HTMLSelectElement
    const subjectOptions = within(subjectSelect).getAllByRole('option').map((o) => o.getAttribute('value'))
    // Already-configured 语文(10) and 数学(20) excluded; only 英语(30) plus empty placeholder remain.
    expect(subjectOptions).toEqual(['', '30'])

    const teacherSelect = within(dialog).getByRole('combobox', { name: zhSubjects.teacherLabel }) as HTMLSelectElement
    const teacherOptionValues = within(teacherSelect).getAllByRole('option').map((o) => o.getAttribute('value'))
    expect(teacherOptionValues).toEqual(['', '5', '6'])

    await user.selectOptions(subjectSelect, '30')

    // Teaching with no teacher selected blocks submit with teacherRequiredWhenTeaching and sends no POST.
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith(zhSubjects.teacherRequiredWhenTeaching)
    })
    expect(postSpy).not.toHaveBeenCalledWith('/subjects/class', expect.anything())

    await user.selectOptions(teacherSelect, '5')

    // While is_teaching=true: clear button hidden and empty option disabled (cannot pick fake null).
    expect(within(dialog).queryByRole('button', { name: zhSubjects.clearTeacher })).toBeNull()
    expect((teacherSelect.querySelector('option[value=""]') as HTMLOptionElement).disabled).toBe(true)

    const teachingGroup = within(dialog).getByRole('radiogroup', { name: zhSubjects.isTeaching })
    await user.click(within(teachingGroup).getByRole('radio', { name: zhCommon.no }))

    // With is_teaching=false: clear button is offered and clears residual teacher cleanly.
    await user.click(within(dialog).getByRole('button', { name: zhSubjects.clearTeacher }))
    expect((within(dialog).getByRole('combobox', { name: zhSubjects.teacherLabel }) as HTMLSelectElement).value).toBe('')

    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/subjects/class', {
        class_id: 1,
        subject_id: 30,
        teacher_id: null,
        is_teaching: false,
        is_score_related: true,
      })
    })
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(zhSubjects.classSubjectCreated)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await within(activePanel()).findByRole('row', { name: /英语/ })

    // Edit existing 语文 row: subject select disabled, toggle is_score_related radio to 否.
    // teacher_id is unchanged so PUT body must NOT include teacher_id.
    const row = within(activePanel()).getByRole('row', { name: /语文/ })
    await user.click(within(row).getByRole('button', { name: zhCommon.edit }))
    const editDialog = await screen.findByRole('dialog', { name: zhSubjects.editClassSubject })
    expect((within(editDialog).getByLabelText(zhSubjects.standardSubjectLabel) as HTMLSelectElement).disabled).toBe(true)

    const scoreGroup = within(editDialog).getByRole('radiogroup', { name: zhSubjects.isScoreRelated })
    await user.click(within(scoreGroup).getByRole('radio', { name: zhCommon.no }))
    await user.click(within(editDialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/subjects/class/101', {
        is_teaching: true,
        is_score_related: false,
      })
    })
  })

  it('switches is_score_related on a resigned-teacher row without teacher_id and renders resigned option with suffix once', async () => {
    seedRole('teacher', 1)
    const fx = buildFixtures()
    fx.csRows.push({
      id: 103,
      class_id: 1,
      class_name: '七年级1班',
      subject_id: 30,
      subject_name: '英语',
      teacher_id: 7,
      teacher_name: '离职教师',
      teacher_phone: '13800000007',
      is_teaching: true,
      is_score_related: true,
      created_at: '2026-01-04T08:00:00',
    })
    const { putSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await user.click(await screen.findByRole('tab', { name: zhSubjects.tabClassSubjects }))
    await within(activePanel()).findByRole('row', { name: /英语/ })

    const row = within(activePanel()).getByRole('row', { name: /英语/ })
    const inlineSelect = within(row).getByRole('combobox', {
      name: formatTemplate(zhSubjects.teacherSelectLabel, { subject: '英语' }),
    }) as HTMLSelectElement
    const values = within(inlineSelect).getAllByRole('option').map((o) => o.getAttribute('value'))
    expect(values).not.toContain('')
    expect(new Set(values).size).toBe(values.length)
    expect(values.filter((v) => v === '7')).toHaveLength(1)
    const resignedOption = inlineSelect.querySelector('option[value="7"]') as HTMLOptionElement
    expect(resignedOption.textContent).toBe(`离职教师${zhSubjects.inactiveTeacherSuffix}`)

    await user.click(within(row).getByRole('switch', {
      name: formatTemplate(zhSubjects.scoreRelatedSwitchLabel, { subject: '英语' }),
    }))
    await waitFor(() => {
      expect(putSpy).toHaveBeenLastCalledWith('/subjects/class/103', { is_score_related: false })
    })
    await waitFor(() => {
      expect(screen.getByRole('switch', {
        name: formatTemplate(zhSubjects.scoreRelatedSwitchLabel, { subject: '英语' }),
      })).toHaveAttribute('aria-checked', 'false')
    })
    expect(screen.queryByText('只能选择在职教师')).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('edits resigned-teacher row in dialog omitting unchanged teacher_id and sending newly chosen active teacher_id', async () => {
    seedRole('teacher', 1)
    const fx = buildFixtures()
    fx.csRows.push({
      id: 103,
      class_id: 1,
      class_name: '七年级1班',
      subject_id: 30,
      subject_name: '英语',
      teacher_id: 7,
      teacher_name: '离职教师',
      teacher_phone: '13800000007',
      is_teaching: true,
      is_score_related: true,
      created_at: '2026-01-04T08:00:00',
    })
    const { putSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await user.click(await screen.findByRole('tab', { name: zhSubjects.tabClassSubjects }))
    await within(activePanel()).findByRole('row', { name: /英语/ })

    const row = within(activePanel()).getByRole('row', { name: /英语/ })
    await user.click(within(row).getByRole('button', { name: zhCommon.edit }))
    const dialog = await screen.findByRole('dialog', { name: zhSubjects.editClassSubject })

    const teacherSelect = within(dialog).getByRole('combobox', { name: zhSubjects.teacherLabel }) as HTMLSelectElement
    expect(teacherSelect.value).toBe('7')
    const allOptions = within(teacherSelect).getAllByRole('option')
    const values = allOptions.map((o) => o.getAttribute('value'))
    expect(new Set(values).size).toBe(values.length)
    const resignedOptions = allOptions.filter((o) => o.getAttribute('value') === '7')
    expect(resignedOptions).toHaveLength(1)
    expect(resignedOptions[0].textContent).toBe(`离职教师${zhSubjects.inactiveTeacherSuffix}`)
    expect((teacherSelect.querySelector('option[value=""]') as HTMLOptionElement).disabled).toBe(true)

    const scoreGroup = within(dialog).getByRole('radiogroup', { name: zhSubjects.isScoreRelated })
    await user.click(within(scoreGroup).getByRole('radio', { name: zhCommon.no }))
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenLastCalledWith('/subjects/class/103', {
        is_teaching: true,
        is_score_related: false,
      })
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(toast.success).toHaveBeenCalledWith(zhSubjects.classSubjectUpdated)
    expect(screen.queryByText('只能选择在职教师')).toBeNull()

    // Reopen edit and switch teacher to active teacher 5 -> teacher_id must be included.
    const rowAgain = within(activePanel()).getByRole('row', { name: /英语/ })
    await user.click(within(rowAgain).getByRole('button', { name: zhCommon.edit }))
    const dialog2 = await screen.findByRole('dialog', { name: zhSubjects.editClassSubject })
    const teacherSelect2 = within(dialog2).getByRole('combobox', { name: zhSubjects.teacherLabel }) as HTMLSelectElement
    await user.selectOptions(teacherSelect2, '5')
    await user.click(within(dialog2).getByRole('button', { name: zhCommon.confirm }))

    await waitFor(() => {
      expect(putSpy).toHaveBeenLastCalledWith('/subjects/class/103', {
        is_teaching: true,
        is_score_related: false,
        teacher_id: 5,
      })
    })
    expect(fx.csRows.find((r) => r.id === 103)?.teacher_id).toBe(5)
  })

  it('saves turning off is_teaching directly without clear-teacher deadlock (I-2)', async () => {
    seedRole('teacher', 1)
    const fx = buildFixtures()
    const { putSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await user.click(await screen.findByRole('tab', { name: zhSubjects.tabClassSubjects }))
    await within(activePanel()).findByRole('row', { name: /语文/ })

    const row = within(activePanel()).getByRole('row', { name: /语文/ })
    await user.click(within(row).getByRole('button', { name: zhCommon.edit }))
    const dialog = await screen.findByRole('dialog', { name: zhSubjects.editClassSubject })
    expect(within(dialog).queryByRole('button', { name: zhSubjects.clearTeacher })).toBeNull()

    const teachingGroup = within(dialog).getByRole('radiogroup', { name: zhSubjects.isTeaching })
    await user.click(within(teachingGroup).getByRole('radio', { name: zhCommon.no }))

    // Do NOT click clearTeacher; saving directly must succeed in one step (backend forces teacher_id=null).
    await user.click(within(dialog).getByRole('button', { name: zhCommon.confirm }))
    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/subjects/class/101', {
        teacher_id: null,
        is_teaching: false,
        is_score_related: true,
      })
    })
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(zhSubjects.classSubjectUpdated)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(fx.csRows.find((r) => r.id === 101)).toMatchObject({ is_teaching: false, teacher_id: null })
  })

  it('deletes class subject after confirm and surfaces 400 score-reference detail inline', async () => {
    seedRole('teacher', 1)
    const fx = buildFixtures()
    const { deleteSpy, failures } = installApiMocks(fx)
    const user = userEvent.setup()
    const detail = '该班级该科目已有 3 条成绩数据，禁止删除；可将「是否授课/是否成绩相关」改为否'

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await user.click(await screen.findByRole('tab', { name: zhSubjects.tabClassSubjects }))
    await within(activePanel()).findByRole('row', { name: /语文/ })

    const row = within(activePanel()).getByRole('row', { name: /语文/ })
    await user.click(within(row).getByRole('button', { name: zhCommon.delete }))
    const confirmBox = await screen.findByRole('dialog')
    expect(confirmBox).toHaveTextContent('七年级1班')
    expect(confirmBox).toHaveTextContent('语文')
    await user.click(within(confirmBox).getByRole('button', { name: zhCommon.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(deleteSpy).not.toHaveBeenCalled()

    failures.set('DELETE /subjects/class/101', { status: 400, detail })
    await user.click(within(row).getByRole('button', { name: zhCommon.delete }))
    const confirmBox2 = await screen.findByRole('dialog')
    await user.click(within(confirmBox2).getByRole('button', { name: zhCommon.delete }))

    expect(await screen.findByText(detail)).toBeInTheDocument()
    expect(deleteSpy).toHaveBeenCalledWith('/subjects/class/101')
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('manages exam type full scores: upsert common/custom types, validation, subject filter and delete fallback', async () => {
    seedRole('admin')
    const fx = buildFixtures()
    const { getSpy, postSpy, deleteSpy } = installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    await within(activePanel()).findByText('语文')
    await user.click(screen.getByRole('tab', { name: zhSubjects.tabExamFullScore }))

    const panel = activePanel()
    await within(panel).findByText('开学考')
    expect(within(panel).getByText(zhSubjects.examTypeFullScoreTip)).toBeInTheDocument()

    const subjectSelect = within(panel).getByLabelText(zhSubjects.standardSubjectLabel) as HTMLSelectElement
    const examTypeSelect = within(panel).getByLabelText(zhSubjects.examTypeLabel) as HTMLSelectElement
    const customTypeInput = within(panel).getByLabelText(zhSubjects.customExamTypeLabel)
    const scoreInput = within(panel).getByLabelText(zhSubjects.fullScoreLabel)

    // Default subject is first subject (10) and default full_score 100.
    expect(subjectSelect.value).toBe('10')
    expect(scoreInput).toHaveValue('100')

    await user.selectOptions(subjectSelect, '20')
    await user.selectOptions(examTypeSelect, '期末考试')
    await user.clear(scoreInput)
    await user.type(scoreInput, '130')
    await user.click(within(panel).getByRole('button', { name: zhCommon.save }))

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/subjects/exam-type-full-scores', {
        subject_id: 20,
        exam_type: '期末考试',
        full_score: 130,
      })
      expect(toast.success).toHaveBeenCalledWith(zhSubjects.examTypeFullScoreSaved)
    })

    // Custom exam type overrides dropdown when non-empty.
    await user.type(customTypeInput, '期中加试')
    await user.click(within(panel).getByRole('button', { name: zhCommon.save }))
    await waitFor(() => {
      expect(postSpy).toHaveBeenLastCalledWith('/subjects/exam-type-full-scores', {
        subject_id: 20,
        exam_type: '期中加试',
        full_score: 130,
      })
    })
    await within(panel).findByText('期中加试')

    // Filter configs by subject_id via query params, then reset back to all subjects.
    await user.selectOptions(within(panel).getByLabelText(zhSubjects.filterBySubject), '20')
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('/subjects/exam-type-full-scores', {
        params: { subject_id: 20 },
      })
    })
    await user.selectOptions(within(panel).getByLabelText(zhSubjects.filterBySubject), '')
    await within(panel).findByText('开学考')

    // Delete has no confirm dialog (legacy parity) and explains fallback to subject default.
    const configRow = within(panel).getByRole('row', { name: /开学考/ })
    await user.click(within(configRow).getByRole('button', { name: zhCommon.delete }))
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('/subjects/exam-type-full-scores/902')
      expect(toast.success).toHaveBeenCalledWith(zhSubjects.examTypeFullScoreDeleted)
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Missing exam type triggers warning and no POST.
    await user.selectOptions(examTypeSelect, '')
    await user.clear(customTypeInput)
    const postCountBefore = postSpy.mock.calls.filter((c) => c[0] === '/subjects/exam-type-full-scores').length
    await user.click(within(panel).getByRole('button', { name: zhCommon.save }))
    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith(zhSubjects.selectSubjectAndExamType)
    })
    expect(postSpy.mock.calls.filter((c) => c[0] === '/subjects/exam-type-full-scores')).toHaveLength(postCountBefore)
  })

  it('non-admin gets read-only standard/exam-type panels but keeps class subject controls', async () => {
    seedRole('teacher', 1)
    const fx = buildFixtures()
    installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects' })
    await flushAsync()
    const standardPanel = activePanel()
    await within(standardPanel).findByText('语文')
    expect(within(standardPanel).queryByRole('button', { name: zhSubjects.addStandardSubject })).toBeNull()
    expect(within(standardPanel).queryByRole('button', { name: zhCommon.edit })).toBeNull()
    expect(within(standardPanel).queryByRole('button', { name: zhCommon.delete })).toBeNull()

    await user.click(screen.getByRole('tab', { name: zhSubjects.tabClassSubjects }))
    expect(within(activePanel()).getByRole('button', { name: zhSubjects.addClassSubject })).toBeEnabled()
    expect(within(activePanel()).getAllByRole('switch').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('tab', { name: zhSubjects.tabExamFullScore }))
    const examPanel = activePanel()
    await within(examPanel).findByText('开学考')
    expect(within(examPanel).queryByRole('button', { name: zhCommon.save })).toBeNull()
    expect(within(examPanel).queryByRole('button', { name: zhCommon.delete })).toBeNull()
  })

  it('renders English UI strings and translated common exam type labels under en-US', async () => {
    seedRole('admin')
    const fx = buildFixtures()
    installApiMocks(fx)
    const user = userEvent.setup()

    renderWithProviders(<SubjectsPage />, { route: '/subjects', locale: 'en-US' })
    await flushAsync()
    expect(await screen.findByRole('heading', { name: enSubjects.pageTitle })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: enSubjects.tabStandard })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: enSubjects.tabClassSubjects })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: enSubjects.tabExamFullScore })).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: enSubjects.tabExamFullScore }))
    const panel = activePanel()
    await within(panel).findByText('开学考')
    expect(within(panel).getByRole('cell', { name: enSubjects.examTypeMock })).toBeInTheDocument()
    expect(within(panel).queryByRole('cell', { name: zhSubjects.examTypeMock })).toBeNull()
  })
})
