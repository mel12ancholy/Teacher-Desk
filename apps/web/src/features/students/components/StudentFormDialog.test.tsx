import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '../../../../../../tests/frontend/setup'
import StudentFormDialog from './StudentFormDialog'
import type { Student } from '../types'

const classes = [
  { id: 1, name: '高一(1)班', grade: 1 },
  { id: 2, name: '高一(2)班', grade: 1 },
]

const editingStudent: Student = {
  id: 9,
  name: '李四',
  student_no: '002',
  gender: 'female',
  class_id: 2,
  phone: '13700000000',
  parent_phone: null,
  address: '上海市',
  class_name: '高一(2)班',
  parent_code: null,
}

describe('StudentFormDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('initializes create form with first class default and male gender, emits exact payload', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onOpenChange = vi.fn()
    renderWithProviders(
      <StudentFormDialog
        open
        onOpenChange={onOpenChange}
        isEdit={false}
        student={null}
        classes={classes}
        onSubmit={onSubmit}
      />,
    )

    const dialog = screen.getByRole('dialog')
    const classSelect = within(dialog).getByLabelText('班级')
    expect(classSelect).toHaveValue('1')
    expect(within(dialog).getByRole('radio', { name: '男' })).toBeChecked()
    expect(within(dialog).getByText('学号在班级内唯一，不能重复')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('姓名'), '张三')
    await user.type(within(dialog).getByLabelText('学号'), '001')
    await user.type(within(dialog).getByLabelText('电话'), '13800138000')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: '张三',
        student_no: '001',
        gender: 'male',
        class_id: 1,
        phone: '13800138000',
        parent_phone: '',
        address: '',
      })
    })
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('validates required name, student_no and class before calling onSubmit', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    renderWithProviders(
      <StudentFormDialog
        open
        onOpenChange={vi.fn()}
        isEdit={false}
        student={null}
        classes={[]}
        onSubmit={onSubmit}
      />,
    )

    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    expect(await within(dialog).findByText('请输入姓名')).toBeInTheDocument()
    expect(within(dialog).getByText('请输入学号')).toBeInTheDocument()
    expect(within(dialog).getByText('请选择班级')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('validates class required when user clears default class selection', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    renderWithProviders(
      <StudentFormDialog
        open
        onOpenChange={vi.fn()}
        isEdit={false}
        student={null}
        classes={classes}
        onSubmit={onSubmit}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('姓名'), '张三')
    await user.type(within(dialog).getByLabelText('学号'), '001')
    await user.selectOptions(within(dialog).getByLabelText('班级'), '')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    expect(await within(dialog).findByText('请选择班级')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('disables student_no in edit mode, prefills fields and submits full legacy payload', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    renderWithProviders(
      <StudentFormDialog
        open
        onOpenChange={vi.fn()}
        isEdit
        student={editingStudent}
        classes={classes}
        onSubmit={onSubmit}
      />,
    )

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: '编辑学生' })).toBeInTheDocument()
    const studentNoInput = within(dialog).getByLabelText('学号')
    expect(studentNoInput).toBeDisabled()
    expect(studentNoInput).toHaveValue('002')
    expect(within(dialog).getByRole('radio', { name: '女' })).toBeChecked()
    expect(within(dialog).getByLabelText('班级')).toHaveValue('2')
    expect(within(dialog).getByLabelText('家长电话')).toHaveValue('')

    await user.clear(within(dialog).getByLabelText('电话'))
    await user.type(within(dialog).getByLabelText('电话'), '13511112222')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: '李四',
        student_no: '002',
        gender: 'female',
        class_id: 2,
        phone: '13511112222',
        parent_phone: '',
        address: '上海市',
      })
    })
  })

  it('shows backend 400 duplicate student_no detail inline and keeps dialog open on failure', async () => {
    const user = userEvent.setup()
    const onSubmit = vi
      .fn()
      .mockRejectedValue({ response: { status: 400, data: { detail: '该班级中学号已存在' } } })
    const onOpenChange = vi.fn()
    renderWithProviders(
      <StudentFormDialog
        open
        onOpenChange={onOpenChange}
        isEdit={false}
        student={null}
        classes={classes}
        onSubmit={onSubmit}
      />,
    )

    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('姓名'), '张三')
    await user.type(within(dialog).getByLabelText('学号'), '001')
    await user.click(within(dialog).getByRole('button', { name: '确认' }))

    expect(await within(dialog).findByText('该班级中学号已存在')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('shows submitting state while onSubmit is pending and prevents double submit', async () => {
    const user = userEvent.setup()
    let resolveSubmit: (() => void) | undefined
    const onSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSubmit = resolve
        }),
    )
    renderWithProviders(
      <StudentFormDialog
        open
        onOpenChange={vi.fn()}
        isEdit={false}
        student={null}
        classes={classes}
        onSubmit={onSubmit}
      />,
    )
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('姓名'), '张三')
    await user.type(within(dialog).getByLabelText('学号'), '001')
    const submitButton = within(dialog).getByRole('button', { name: '确认' })
    await user.click(submitButton)
    expect(submitButton).toBeDisabled()
    await user.click(submitButton)
    expect(onSubmit).toHaveBeenCalledTimes(1)

    resolveSubmit?.()
    await waitFor(() => expect(submitButton).not.toBeDisabled())
  })

  it('resets dirty form when closed and reopened', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const { rerender } = renderWithProviders(
      <StudentFormDialog
        open
        onOpenChange={onOpenChange}
        isEdit={false}
        student={null}
        classes={classes}
        onSubmit={vi.fn()}
      />,
    )
    await user.type(screen.getByLabelText('姓名'), '未提交姓名')
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)

    rerender(
      <StudentFormDialog
        open={false}
        onOpenChange={onOpenChange}
        isEdit={false}
        student={null}
        classes={classes}
        onSubmit={vi.fn()}
      />,
    )
    rerender(
      <StudentFormDialog
        open
        onOpenChange={onOpenChange}
        isEdit={false}
        student={null}
        classes={classes}
        onSubmit={vi.fn()}
      />,
    )
    expect(screen.getByLabelText('姓名')).toHaveValue('')
  })
})
