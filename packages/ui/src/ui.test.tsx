import { useState } from 'react'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../../tests/frontend/setup'
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Dialog,
  Drawer,
  Dropdown,
  Empty,
  FileUpload,
  FormField,
  Input,
  InputNumber,
  Label,
  LoadingState,
  PageHeader,
  Pagination,
  Progress,
  RadioGroup,
  Select,
  Statistic,
  Switch,
  Table,
  Tabs,
  TBody,
  TD,
  TH,
  THead,
  Textarea,
  TR,
  confirmDialog,
  alertDialog,
  promptDialog,
  toast,
} from './index'
import { cn } from './lib/utils'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('cn utility and basic form controls', () => {
  it('merges Tailwind classes resolving conflicts', () => {
    expect(cn('px-2', 'px-4', 'font-medium')).toBe('px-4 font-medium')
  })

  it('Button disables interaction while loading and renders children accessibly', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    const { rerender } = renderWithProviders(
      <Button loading onClick={onClick} variant="default" size="default">
        Save
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await user.click(button)
    expect(onClick).not.toHaveBeenCalled()

    rerender(
      <Button loading={false} onClick={onClick} variant="outline" size="sm" type="submit">
        Save
      </Button>,
    )
    const activeButton = screen.getByRole('button', { name: 'Save' })
    expect(activeButton).toBeEnabled()
    expect(activeButton).toHaveAttribute('type', 'submit')
    await user.click(activeButton)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('Button supports variant and size classes without Chinese text in source', () => {
    const { rerender } = renderWithProviders(<Button variant="destructive">Delete</Button>)
    expect(screen.getByRole('button').className).toContain('bg-destructive')
    rerender(<Button variant="ghost" size="icon" aria-label="icon-btn">X</Button>)
    const iconBtn = screen.getByRole('button', { name: 'icon-btn' })
    expect(iconBtn.className).toContain('h-9')
  })

  it('Input, Textarea and Label forward native props and onChange', async () => {
    const user = userEvent.setup()
    const onInputChange = vi.fn()
    const onAreaChange = vi.fn()
    renderWithProviders(
      <div>
        <Label htmlFor="name-input">Name</Label>
        <Input id="name-input" defaultValue="Ada" onChange={onInputChange} placeholder="Enter name" />
        <Textarea aria-label="Notes" defaultValue="" onChange={onAreaChange} placeholder="Notes" />
      </div>,
    )

    await user.type(screen.getByLabelText('Name'), ' Lovelace')
    expect(onInputChange).toHaveBeenCalled()
    await user.type(screen.getByLabelText('Notes'), 'abc')
    expect(onAreaChange).toHaveBeenCalled()
  })

  it('Select renders placeholder option with empty value and selects children options', async () => {
    const user = userEvent.setup()
    function Harness() {
      const [value, setValue] = useState('')
      return (
        <Select
          aria-label="Class"
          placeholder="Please select"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          <option value="1">Class One</option>
          <option value="2">Class Two</option>
        </Select>
      )
    }
    const { rerender } = renderWithProviders(<Harness />)
    const select = screen.getByRole('combobox', { name: 'Class' })
    const placeholderOption = within(select).getByRole('option', { name: 'Please select' })
    expect(placeholderOption).toHaveValue('')
    await user.selectOptions(select, '2')
    expect((select as HTMLSelectElement).value).toBe('2')
    expect(select.className).toContain('h-9')

    rerender(<Select aria-label="No placeholder"><option value="x">X</option></Select>)
    expect(within(screen.getByRole('combobox')).queryByRole('option', { name: 'Please select' })).toBeNull()
  })

  it('Checkbox and Switch call checked callbacks and respect disabled', async () => {
    const user = userEvent.setup()
    const onCheckbox = vi.fn()
    const onSwitch = vi.fn()
    let checkboxCheckedAtEvent = false
    function Harness() {
      const [checked, setChecked] = useState(false)
      return (
        <div>
          <Checkbox
            aria-label="Agree"
            checked={checked}
            onChange={(event) => {
              checkboxCheckedAtEvent = event.target.checked
              setChecked(event.target.checked)
              onCheckbox(event)
            }}
          />
          <Switch checked={false} onCheckedChange={onSwitch} aria-label="Notifications" />
        </div>
      )
    }
    const { rerender } = renderWithProviders(<Harness />)
    await user.click(screen.getByRole('checkbox', { name: 'Agree' }))
    expect(onCheckbox).toHaveBeenCalledTimes(1)
    expect(checkboxCheckedAtEvent).toBe(true)
    expect(screen.getByRole('checkbox', { name: 'Agree' })).toBeChecked()

    const switchEl = screen.getByRole('switch', { name: 'Notifications' })
    expect(switchEl).toHaveAttribute('aria-checked', 'false')
    await user.click(switchEl)
    expect(onSwitch).toHaveBeenCalledWith(true)

    rerender(
      <div>
        <Checkbox aria-label="Agree" disabled />
        <Switch checked={false} onCheckedChange={onSwitch} disabled aria-label="Notifications" />
      </div>,
    )
    onSwitch.mockClear()
    await user.click(screen.getByRole('switch', { name: 'Notifications' }))
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('RadioGroup renders native radios, calls onValueChange and respects direction and disabled options', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    renderWithProviders(
      <RadioGroup
        aria-label="Exam type"
        value="midterm"
        onValueChange={onValueChange}
        direction="vertical"
        options={[
          { value: 'midterm', label: 'Midterm' },
          { value: 'final', label: 'Final' },
          { value: 'quiz', label: 'Quiz', disabled: true },
        ]}
      />,
    )
    const group = screen.getByRole('radiogroup', { name: 'Exam type' })
    expect(group.className).toContain('flex-col')
    expect(screen.getByRole('radio', { name: 'Midterm' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Final' }))
    expect(onValueChange).toHaveBeenCalledWith('final')
    await user.click(screen.getByRole('radio', { name: 'Quiz' }))
    expect(onValueChange).not.toHaveBeenCalledWith('quiz')
  })

  it('InputNumber parses numbers, converts empty input to null and passes min/max', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<number | null>(null)
      return (
        <InputNumber
          aria-label="Score"
          value={value}
          onChange={(next) => {
            onChange(next)
            setValue(next)
          }}
          min={0}
          max={100}
          step={1}
          placeholder="0-100"
        />
      )
    }
    renderWithProviders(<Harness />)
    const input = screen.getByRole('spinbutton', { name: 'Score' })
    expect(input).toHaveAttribute('min', '0')
    expect(input).toHaveAttribute('max', '100')
    expect(input).toHaveAttribute('step', '1')
    expect(input).toHaveAttribute('placeholder', '0-100')

    await user.type(input, '85')
    expect(onChange).toHaveBeenLastCalledWith(85)
    expect((input as HTMLInputElement).value).toBe('85')

    await user.clear(input)
    expect(onChange).toHaveBeenLastCalledWith(null)
    expect((input as HTMLInputElement).value).toBe('')
  })

  it('FormField renders label, required marker, hint and error message', () => {
    renderWithProviders(
      <FormField label="Score" required hint="Between 0 and 100" error="Score is required" htmlFor="score">
        <Input id="score" />
      </FormField>,
    )
    expect(screen.getByText('Score')).toBeInTheDocument()
    expect(screen.getByText('Between 0 and 100')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Score is required')
  })
})

describe('containers, data display and tabs', () => {
  it('Card renders title, extra, children and supports noPadding', () => {
    const { container, rerender } = renderWithProviders(
      <Card title="Summary" extra={<button type="button">More</button>}>
        <span>Body content</span>
      </Card>,
    )
    expect(screen.getByText('Summary')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument()
    expect(screen.getByText('Body content')).toBeInTheDocument()
    expect(container.querySelector('.p-4')).not.toBeNull()

    rerender(
      <Card title="Flush" noPadding>
        <span>Flush body</span>
      </Card>,
    )
    expect(screen.getByText('Flush body')).toBeInTheDocument()
    expect(container.querySelector('.p-4')).toBeNull()
  })

  it('PageHeader, Badge, Alert, Statistic and Descriptions render content and semantics', () => {
    renderWithProviders(
      <div>
        <PageHeader title="Students" description="Manage students" actions={<button type="button">Add</button>} />
        <Badge variant="success">Active</Badge>
        <Badge variant="warning">Pending</Badge>
        <Alert variant="warning" title="Heads up">Check full score</Alert>
        <Statistic title="Average" value={88.5} prefix="~" suffix="pts" />
        <Descriptions
          columns={3}
          items={[
            { label: 'Teacher', children: 'Li' },
            { label: 'Room', children: '302' },
          ]}
        />
      </div>,
    )
    expect(screen.getByRole('heading', { name: 'Students' })).toBeInTheDocument()
    expect(screen.getByText('Manage students')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Heads up')
    expect(screen.getByText('Average')).toBeInTheDocument()
    expect(screen.getByText('88.5')).toBeInTheDocument()
    expect(screen.getByText('Teacher').closest('dl')?.className).toContain('lg:grid-cols-3')
  })

  it('Table family wraps in horizontal scroll container and forwards cell props', async () => {
    const user = userEvent.setup()
    const onThClick = vi.fn()
    const onTdClick = vi.fn()
    renderWithProviders(
      <Table aria-label="Scores table">
        <THead>
          <TR>
            <TH colSpan={2} onClick={onThClick} className="extra-th">Name</TH>
          </TR>
        </THead>
        <TBody>
          <TR>
            <TD rowSpan={2} onClick={onTdClick} className="extra-td">Alice</TD>
          </TR>
        </TBody>
      </Table>,
    )
    const table = screen.getByRole('table', { name: 'Scores table' })
    expect(table.parentElement?.className).toContain('overflow-x-auto')
    const th = screen.getByText('Name').closest('th') as HTMLTableCellElement
    expect(th.colSpan).toBe(2)
    expect(th.className).toContain('whitespace-nowrap')
    expect(th.className).toContain('extra-th')
    const td = screen.getByText('Alice').closest('td') as HTMLTableCellElement
    expect(td.rowSpan).toBe(2)
    expect(td.className).toContain('extra-td')
    await user.click(th)
    expect(onThClick).toHaveBeenCalledTimes(1)
    await user.click(td)
    expect(onTdClick).toHaveBeenCalledTimes(1)
  })

  it('Pagination disables boundaries, emits 1-based page changes and optional page size changes', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()
    const onPageSizeChange = vi.fn()
    const { rerender } = renderWithProviders(
      <Pagination page={1} pageSize={10} total={25} onPageChange={onPageChange} />,
    )
    expect(screen.getByRole('button', { name: /上一页|Previous/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /下一页|Next/ })).toBeEnabled()
    expect(screen.queryByRole('combobox')).toBeNull()

    await user.click(screen.getByRole('button', { name: /下一页|Next/ }))
    expect(onPageChange).toHaveBeenLastCalledWith(2)
    await user.click(screen.getByRole('button', { name: '3' }))
    expect(onPageChange).toHaveBeenLastCalledWith(3)

    rerender(
      <Pagination
        page={3}
        pageSize={10}
        total={25}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        pageSizeOptions={[10, 20, 50]}
      />,
    )
    expect(screen.getByRole('button', { name: /下一页|Next/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /上一页|Previous/ }))
    expect(onPageChange).toHaveBeenLastCalledWith(2)
    expect(screen.getByRole('button', { name: '3' })).toHaveAttribute('aria-current', 'page')

    await user.selectOptions(screen.getByRole('combobox'), '20')
    expect(onPageSizeChange).toHaveBeenCalledWith(20)

    rerender(<Pagination page={1} pageSize={10} total={0} onPageChange={onPageChange} />)
    expect(screen.getByRole('button', { name: /上一页|Previous/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /下一页|Next/ })).toBeDisabled()
  })

  it('Empty, LoadingState and Progress render defaults and custom values', () => {
    renderWithProviders(
      <div>
        <Empty action={<button type="button">Create now</button>} />
        <Empty description="No matching rows" />
        <LoadingState />
        <LoadingState text="Fetching scores" />
        <Progress value={5} max={10} />
      </div>,
    )
    expect(screen.getByText('暂无数据')).toBeInTheDocument()
    expect(screen.getByText('No matching rows')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create now' })).toBeInTheDocument()
    expect(screen.getByText('加载中...')).toBeInTheDocument()
    expect(screen.getByText('Fetching scores')).toBeInTheDocument()
    const bars = screen.getAllByRole('progressbar')
    expect(bars).toHaveLength(1)
    expect(bars[0]).toHaveAttribute('aria-valuenow', '5')
    expect(bars[0]).toHaveAttribute('aria-valuemax', '10')
    expect(bars[0].firstElementChild).toHaveStyle({ width: '50%' })
  })

  it('Tabs render tablist roles, switch panels and keep hidden panel state mounted', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState('a')
      return (
        <Tabs
          value={value}
          onValueChange={(next) => {
            onValueChange(next)
            setValue(next)
          }}
          items={[
            {
              value: 'a',
              label: 'Tab A',
              content: <input aria-label="Tab A input" defaultValue="" />,
            },
            { value: 'b', label: 'Tab B', content: <div>Panel B content</div> },
          ]}
        />
      )
    }
    renderWithProviders(<Harness />)
    expect(screen.getByRole('tablist')).toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)

    const input = screen.getByRole('textbox', { name: 'Tab A input' })
    await user.type(input, 'persisted')
    expect(input).toHaveValue('persisted')

    await user.click(screen.getByRole('tab', { name: 'Tab B' }))
    expect(onValueChange).toHaveBeenLastCalledWith('b')
    expect(screen.getByRole('tab', { name: 'Tab B' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    expect(screen.getByText('Panel B content')).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Tab A input' })).toBeNull()

    await user.click(screen.getByRole('tab', { name: 'Tab A' }))
    expect(screen.getByRole('textbox', { name: 'Tab A input' })).toHaveValue('persisted')
  })
})

describe('dialogs, drawer, dropdown, avatar, upload', () => {
  it('Dialog renders accessible title, description, children and footer and closes via Escape/overlay/close button', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const onFooter = vi.fn()
    const { rerender } = renderWithProviders(
      <Dialog
        open
        onOpenChange={onOpenChange}
        title="Edit student"
        description="Update student details"
        footer={<Button onClick={onFooter}>Save changes</Button>}
      >
        <Input aria-label="Student name" defaultValue="Lin" />
      </Dialog>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Edit student' })
    expect(within(dialog).getByText('Update student details')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Student name')).toHaveValue('Lin')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(onFooter).toHaveBeenCalledTimes(1)

    await user.keyboard('{Escape}')
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    onOpenChange.mockClear()

    const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement
    expect(overlay).not.toBeNull()
    await user.click(overlay)
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    onOpenChange.mockClear()

    await user.click(within(dialog).getByRole('button', { name: /关闭|Close/ }))
    expect(onOpenChange).toHaveBeenLastCalledWith(false)

    rerender(
      <Dialog open={false} onOpenChange={onOpenChange} title="Closed dialog">
        <span>hidden</span>
      </Dialog>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Drawer renders right or left side panel with footer and calls onOpenChange on close', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const { rerender } = renderWithProviders(
      <Drawer open onOpenChange={onOpenChange} title="Filters" footer={<button type="button">Apply</button>}>
        <div>Filter body</div>
      </Drawer>,
    )
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument()
    expect(screen.getByText('Filter body')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument()

    rerender(
      <Drawer open onOpenChange={onOpenChange} side="left" title="Left drawer">
        <div>Left body</div>
      </Drawer>,
    )
    await user.click(screen.getByRole('button', { name: /关闭|Close/ }))
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('Dropdown opens menu from ReactNode or string trigger and runs item onSelect', async () => {
    const user = userEvent.setup()
    const onRename = vi.fn()
    const onDelete = vi.fn()
    renderWithProviders(
      <Dropdown
        trigger={<Button variant="outline">Row actions</Button>}
        items={[
          { label: 'Rename', onSelect: onRename },
          { label: 'Delete', onSelect: onDelete, danger: true },
        ]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Row actions' }))
    const menu = await screen.findByRole('menu')
    const deleteItem = within(menu).getByRole('menuitem', { name: 'Delete' })
    expect(deleteItem.className).toContain('text-destructive')
    await user.click(within(menu).getByRole('menuitem', { name: 'Rename' }))
    await waitFor(() => expect(onRename).toHaveBeenCalledTimes(1))
    expect(onDelete).not.toHaveBeenCalled()

    renderWithProviders(
      <Dropdown
        trigger="Plain trigger"
        items={[{ label: 'Delete', onSelect: onDelete }]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Plain trigger' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1))
  })

  it('Avatar shows image when src loads and fallback on error or missing src', () => {
    renderWithProviders(
      <div>
        <Avatar src="https://example.com/a.png" fallback="AL" alt="Alice avatar" />
        <Avatar fallback="FB" />
      </div>,
    )
    const img = screen.getByRole('img', { name: 'Alice avatar' })
    expect(img).toHaveAttribute('src', 'https://example.com/a.png')
    fireEvent.error(img)
    expect(screen.getByText('AL')).toBeInTheDocument()
    expect(screen.getByText('FB')).toBeInTheDocument()
  })

  it('FileUpload calls onFileSelect with selected File and resets input for reselection', () => {
    const onFileSelect = vi.fn()
    renderWithProviders(
      <FileUpload
        accept=".xlsx"
        onFileSelect={onFileSelect}
        hint="xlsx files only"
        buttonText="Pick file"
      />,
    )
    expect(screen.getByRole('button', { name: 'Pick file' })).toBeInTheDocument()
    expect(screen.getByText('xlsx files only')).toBeInTheDocument()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    expect(input).not.toBeNull()
    expect(input.accept).toBe('.xlsx')

    const file = new File(['content'], 'scores.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.change(input, { target: { files: [file] } })
    expect(onFileSelect).toHaveBeenCalledTimes(2)
    expect(onFileSelect).toHaveBeenLastCalledWith(file)
  })

  it('FileUpload uses common translation for default button text', () => {
    renderWithProviders(<FileUpload onFileSelect={vi.fn()} />)
    expect(screen.getByRole('button', { name: '选择文件' })).toBeInTheDocument()
  })
})

describe('Promise feedback dialogs and toast', () => {
  it('confirmDialog resolves true on confirm and false on cancel/Escape/overlay', async () => {
    const user = userEvent.setup()
    renderWithProviders(<div>Host page</div>)

    let p1!: Promise<boolean>
    act(() => {
      p1 = confirmDialog({ title: 'Delete item', message: 'Cannot undo', confirmText: 'Yes delete' })
    })
    const dialog1 = await screen.findByRole('dialog', { name: 'Delete item' })
    await user.click(within(dialog1).getByRole('button', { name: 'Yes delete' }))
    await expect(p1).resolves.toBe(true)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    let p2!: Promise<boolean>
    act(() => {
      p2 = confirmDialog({ title: 'Cancel case', message: 'Press cancel' })
    })
    const dialog2 = await screen.findByRole('dialog', { name: 'Cancel case' })
    await user.click(within(dialog2).getByRole('button', { name: '取消' }))
    await expect(p2).resolves.toBe(false)

    let p3!: Promise<boolean>
    act(() => {
      p3 = confirmDialog({ title: 'Escape case', message: 'Press escape' })
    })
    await screen.findByRole('dialog', { name: 'Escape case' })
    await user.keyboard('{Escape}')
    await expect(p3).resolves.toBe(false)

    let p4!: Promise<boolean>
    act(() => {
      p4 = confirmDialog({ title: 'Overlay case', message: 'Click overlay' })
    })
    await screen.findByRole('dialog', { name: 'Overlay case' })
    const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement
    await user.click(overlay)
    await expect(p4).resolves.toBe(false)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('buffers confirmDialog requests made before FeedbackHost mount and replays FIFO', async () => {
    const user = userEvent.setup()
    const first = confirmDialog({ title: 'Buffered first', message: 'Body 1', confirmText: 'Confirm 1' })
    const second = confirmDialog({ title: 'Buffered second', message: 'Body 2', confirmText: 'Confirm 2' })

    renderWithProviders(<div>Mounted later</div>)
    expect(await screen.findByRole('dialog', { name: 'Buffered first' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Buffered second' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Confirm 1' }))
    await expect(first).resolves.toBe(true)

    expect(await screen.findByRole('dialog', { name: 'Buffered second' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '取消' }))
    await expect(second).resolves.toBe(false)
  })

  it('alertDialog resolves undefined on confirm', async () => {
    const user = userEvent.setup()
    renderWithProviders(<div />)
    let p!: Promise<void>
    act(() => {
      p = alertDialog({ title: 'Import result', message: 'Imported 12 rows', confirmText: 'Got it' })
    })
    const dialog = await screen.findByRole('dialog', { name: 'Import result' })
    expect(within(dialog).getByText('Imported 12 rows')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }))
    await expect(p).resolves.toBeUndefined()
  })

  it('promptDialog returns entered string (including empty string) and null on cancel', async () => {
    const user = userEvent.setup()
    renderWithProviders(<div />)

    let p1!: Promise<string | null>
    act(() => {
      p1 = promptDialog({
        title: 'Save filter',
        message: 'Name your filter',
        defaultValue: 'Draft',
        placeholder: 'Filter name',
        confirmText: 'Save filter',
      })
    })
    const dialog1 = await screen.findByRole('dialog', { name: 'Save filter' })
    const input = within(dialog1).getByRole('textbox')
    expect(input).toHaveValue('Draft')
    expect(input).toHaveAttribute('placeholder', 'Filter name')
    await user.clear(input)
    await user.type(input, 'My filter{enter}')
    await expect(p1).resolves.toBe('My filter')

    let p2!: Promise<string | null>
    act(() => {
      p2 = promptDialog({ title: 'Empty prompt', message: 'Empty is valid', confirmText: 'OK empty' })
    })
    const dialog2 = await screen.findByRole('dialog', { name: 'Empty prompt' })
    await user.click(within(dialog2).getByRole('button', { name: 'OK empty' }))
    await expect(p2).resolves.toBe('')

    let p3!: Promise<string | null>
    act(() => {
      p3 = promptDialog({ title: 'Cancel prompt', defaultValue: 'keep' })
    })
    await screen.findByRole('dialog', { name: 'Cancel prompt' })
    await user.keyboard('{Escape}')
    await expect(p3).resolves.toBeNull()

    let p4!: Promise<string | null>
    act(() => {
      p4 = promptDialog({ title: 'Button cancel prompt', defaultValue: 'keep' })
    })
    const dialog4 = await screen.findByRole('dialog', { name: 'Button cancel prompt' })
    await user.click(within(dialog4).getByRole('button', { name: '取消' }))
    await expect(p4).resolves.toBeNull()
  })

  it('never leaves dialog promises dangling when FeedbackHost unmounts with open and queued requests', async () => {
    const view = renderWithProviders(<div />)
    let confirmP!: Promise<boolean>
    let promptP!: Promise<string | null>
    let alertP!: Promise<void>
    act(() => {
      confirmP = confirmDialog({ title: 'Open before unmount', message: 'Open' })
      promptP = promptDialog({ title: 'Queued before unmount' })
      alertP = alertDialog({ title: 'Also queued', message: 'Queued alert' })
    })
    expect(await screen.findByRole('dialog', { name: 'Open before unmount' })).toBeInTheDocument()
    act(() => {
      view.unmount()
    })
    await expect(confirmP).resolves.toBe(false)
    await expect(promptP).resolves.toBe(null)
    await expect(alertP).resolves.toBeUndefined()
  })

  it('toast renders through sonner Toaster inside FeedbackHost', async () => {
    renderWithProviders(<div />)
    act(() => {
      toast.success('Saved toast message xyz')
    })
    expect(await screen.findByText('Saved toast message xyz')).toBeInTheDocument()
    act(() => {
      toast.dismiss()
    })
  })
})

describe('review hardening', () => {
  it('InputNumber preserves "-" and "-5" partial typing without premature null emit and emits null only when cleared', () => {
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<number | null>(null)
      return (
        <InputNumber
          aria-label="Signed score"
          value={value}
          onChange={(next) => {
            onChange(next)
            setValue(next)
          }}
        />
      )
    }
    renderWithProviders(<Harness />)
    const input = screen.getByRole('spinbutton', { name: 'Signed score' })

    fireEvent.change(input, { target: { value: '-' } })
    expect(input).toHaveValue('-')
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '-5' } })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith(-5)
    expect(input).toHaveValue('-5')

    fireEvent.change(input, { target: { value: '' } })
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(null)
    expect(input).toHaveValue('')
  })

  it('InputNumber keeps "8." draft visible without reverting and emits 8 then 8.5 for complete numbers', () => {
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<number | null>(null)
      return (
        <InputNumber
          aria-label="Decimal score"
          value={value}
          onChange={(next) => {
            onChange(next)
            setValue(next)
          }}
        />
      )
    }
    renderWithProviders(<Harness />)
    const input = screen.getByRole('spinbutton', { name: 'Decimal score' })

    fireEvent.change(input, { target: { value: '8' } })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith(8)
    expect(input).toHaveValue('8')

    fireEvent.change(input, { target: { value: '8.' } })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(input).toHaveValue('8.')

    fireEvent.change(input, { target: { value: '8.5' } })
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(8.5)
    expect(input).toHaveValue('8.5')
  })

  it('InputNumber syncs draft when external value prop changes and normalizes partial draft on blur', () => {
    const onChange = vi.fn()
    const onBlur = vi.fn()
    const { rerender } = renderWithProviders(
      <InputNumber aria-label="External score" value={10} onChange={onChange} onBlur={onBlur} />,
    )
    const input = screen.getByRole('spinbutton', { name: 'External score' })
    expect(input).toHaveValue('10')

    fireEvent.change(input, { target: { value: '12.' } })
    expect(input).toHaveValue('12.')
    expect(onChange).not.toHaveBeenCalled()

    rerender(<InputNumber aria-label="External score" value={99} onChange={onChange} onBlur={onBlur} />)
    expect(input).toHaveValue('99')

    fireEvent.change(input, { target: { value: '-' } })
    expect(input).toHaveValue('-')
    fireEvent.blur(input)
    expect(input).toHaveValue('99')
    expect(onBlur).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('FormField wires generated id, label association, aria-invalid, aria-required and merged describedby for single child', () => {
    renderWithProviders(
      <div>
        <FormField label="Name" required error="Score is required" hint="0-100">
          <Input placeholder="score" aria-describedby="extra-desc" />
        </FormField>
        <span id="extra-desc">Extra info</span>
        <FormField label="姓名">
          <Input />
        </FormField>
        <FormField label="Age" error="Bad age">
          <Input id="custom-age" />
        </FormField>
      </div>,
    )

    const input = screen.getByLabelText('Name') as HTMLInputElement
    expect(input.tagName).toBe('INPUT')
    expect(input.id).toBeTruthy()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAttribute('aria-required', 'true')
    const error = screen.getByText('Score is required')
    expect(error).toHaveAttribute('role', 'alert')
    expect(error.id).toBeTruthy()
    const hint = screen.getByText('0-100')
    expect(hint.id).toBeTruthy()
    const describedBy = (input.getAttribute('aria-describedby') ?? '').split(/\s+/)
    expect(describedBy).toEqual(expect.arrayContaining([error.id, hint.id, 'extra-desc']))
    expect(screen.getByText('*')).toBeInTheDocument()

    const zhInput = screen.getByLabelText('姓名')
    expect(zhInput).toHaveAttribute('aria-invalid', 'false')
    expect(zhInput).not.toHaveAttribute('aria-required')

    const ageInput = screen.getByLabelText('Age')
    expect(ageInput.id).toBe('custom-age')
  })

  it('Pagination clamps out-of-range page for active state and callbacks and hides page numbers for <=1 page', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()
    const { rerender } = renderWithProviders(
      <Pagination page={10} total={30} pageSize={10} onPageChange={onPageChange} />,
    )
    expect(screen.getByRole('button', { name: '3' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: /下一页|Next/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /上一页|Previous/ }))
    expect(onPageChange).toHaveBeenLastCalledWith(2)

    rerender(<Pagination page={-2} total={30} pageSize={10} onPageChange={onPageChange} />)
    expect(screen.getByRole('button', { name: '1' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: /上一页|Previous/ })).toBeDisabled()

    onPageChange.mockClear()
    rerender(<Pagination page={1} total={0} pageSize={10} onPageChange={onPageChange} />)
    expect(screen.queryByRole('button', { name: '1' })).toBeNull()
    expect(screen.queryByRole('button', { name: '2' })).toBeNull()
    expect(screen.getByRole('button', { name: /上一页|Previous/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /下一页|Next/ })).toBeDisabled()
    expect(screen.getByText('共 0 条')).toBeInTheDocument()

    rerender(<Pagination page={1} total={5} pageSize={10} onPageChange={onPageChange} />)
    expect(screen.queryByRole('button', { name: '1' })).toBeNull()
    expect(screen.getByText('共 5 条')).toBeInTheDocument()

    rerender(<Pagination page={8} total={200} pageSize={10} onPageChange={onPageChange} />)
    expect(screen.getByRole('button', { name: '8' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: '1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '20' })).toBeInTheDocument()
  })

  it('Dialog supports onSubmit form wrapping footer submit, formId external submit and Radix prop forwarding', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const onPlainClick = vi.fn()
    const onEscapeKeyDown = vi.fn()
    const onOpenChange = vi.fn()

    renderWithProviders(
      <>
        <Dialog
          open
          onOpenChange={onOpenChange}
          title="Edit student form"
          modal={false}
          onSubmit={onSubmit}
          formId="student-form"
          onEscapeKeyDown={onEscapeKeyDown}
          aria-describedby="custom-desc"
          footer={
            <>
              <Button type="button" onClick={onPlainClick}>
                Plain action
              </Button>
              <Button type="submit">Submit student</Button>
            </>
          }
        >
          <Input aria-label="Student field" />
          <div id="custom-desc">Custom dialog description</div>
        </Dialog>
        <Button type="submit" form="student-form">
          External submit
        </Button>
      </>,
    )

    const dialog = screen.getByRole('dialog', { name: 'Edit student form' })
    expect((dialog.getAttribute('aria-describedby') ?? '').split(/\s+/)).toContain('custom-desc')

    const submitButton = within(dialog).getByRole('button', { name: 'Submit student' })
    const form = submitButton.closest('form')
    expect(form).not.toBeNull()
    expect(form?.id).toBe('student-form')

    await user.click(within(dialog).getByRole('button', { name: 'Plain action' }))
    expect(onPlainClick).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()

    await user.click(submitButton)
    expect(onSubmit).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'External submit' }))
    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(onPlainClick).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onEscapeKeyDown).toHaveBeenCalledTimes(1)
  })

  it('Drawer supports onSubmit form wrapping footer submit', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithProviders(
      <Drawer
        open
        onOpenChange={vi.fn()}
        title="Filter drawer form"
        onSubmit={onSubmit}
        footer={<Button type="submit">Apply filters</Button>}
      >
        <Input aria-label="Filter keyword" />
      </Drawer>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Filter drawer form' })
    const submitButton = within(dialog).getByRole('button', { name: 'Apply filters' })
    expect(submitButton.closest('form')).not.toBeNull()
    await user.click(submitButton)
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('Dialog and Drawer prevent native form navigation when only formId is provided', () => {
    renderWithProviders(
      <>
        <Dialog open modal={false} onOpenChange={vi.fn()} title="Form only dialog" formId="external-dialog-form">
          <span>Body</span>
        </Dialog>
        <Drawer open modal={false} onOpenChange={vi.fn()} title="Form only drawer" formId="external-drawer-form">
          <span>Body</span>
        </Drawer>
      </>,
    )
    expect(fireEvent.submit(document.getElementById('external-dialog-form')!)).toBe(false)
    expect(fireEvent.submit(document.getElementById('external-drawer-form')!)).toBe(false)
  })

  it('Tabs supports ArrowLeft/ArrowRight/Home/End roving keyboard focus and falls back for invalid value', () => {
    const onValueChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState('a')
      return (
        <Tabs
          value={value}
          onValueChange={(next) => {
            onValueChange(next)
            setValue(next)
          }}
          items={[
            { value: 'a', label: 'Key A', content: <div>Key panel A</div> },
            { value: 'b', label: 'Key B', content: <div>Key panel B</div> },
            { value: 'c', label: 'Key C', content: <div>Key panel C</div> },
          ]}
        />
      )
    }
    const { unmount } = renderWithProviders(<Harness />)
    const tabA = screen.getByRole('tab', { name: 'Key A' })
    const tabB = screen.getByRole('tab', { name: 'Key B' })
    const tabC = screen.getByRole('tab', { name: 'Key C' })
    act(() => {
      tabA.focus()
    })

    fireEvent.keyDown(tabA, { key: 'ArrowRight' })
    expect(onValueChange).toHaveBeenLastCalledWith('b')
    expect(tabB).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(tabB)

    fireEvent.keyDown(tabB, { key: 'End' })
    expect(onValueChange).toHaveBeenLastCalledWith('c')
    expect(tabC).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(tabC)

    fireEvent.keyDown(tabC, { key: 'Home' })
    expect(onValueChange).toHaveBeenLastCalledWith('a')
    expect(document.activeElement).toBe(tabA)

    fireEvent.keyDown(tabA, { key: 'ArrowLeft' })
    expect(onValueChange).toHaveBeenLastCalledWith('c')
    expect(document.activeElement).toBe(tabC)
    unmount()

    renderWithProviders(
      <Tabs
        value="does-not-exist"
        onValueChange={vi.fn()}
        items={[
          { value: 'first', label: 'First fallback', content: <div>First panel visible</div> },
          { value: 'second', label: 'Second option', content: <div>Second panel content</div> },
        ]}
      />,
    )
    expect(screen.getByRole('tab', { name: 'First fallback' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('First panel visible')).toBeVisible()
  })

  it('promptDialog labels input with placeholder or title fallback and exposes message via description', async () => {
    const user = userEvent.setup()
    renderWithProviders(<div />)

    let p1!: Promise<string | null>
    act(() => {
      p1 = promptDialog({
        title: 'Rename item',
        message: 'Enter a new name for this item',
        placeholder: 'Item name placeholder',
        confirmText: 'Save renamed',
      })
    })
    const dialog1 = await screen.findByRole('dialog', { name: 'Rename item' })
    expect(within(dialog1).getByRole('textbox', { name: 'Item name placeholder' })).toBeInTheDocument()
    expect(within(dialog1).getAllByText('Enter a new name for this item')).toHaveLength(1)
    const describedBy1 = dialog1.getAttribute('aria-describedby')
    expect(describedBy1).toBeTruthy()
    expect(document.getElementById(describedBy1!)?.textContent).toContain('Enter a new name for this item')
    await user.click(within(dialog1).getByRole('button', { name: 'Save renamed' }))
    await expect(p1).resolves.toBe('')

    let p2!: Promise<string | null>
    act(() => {
      p2 = promptDialog({ title: 'Fallback input label', confirmText: 'Done fallback' })
    })
    const dialog2 = await screen.findByRole('dialog', { name: 'Fallback input label' })
    expect(within(dialog2).getByRole('textbox', { name: 'Fallback input label' })).toBeInTheDocument()
    await user.click(within(dialog2).getByRole('button', { name: 'Done fallback' }))
    await expect(p2).resolves.toBe('')
  })

  it('FileUpload forwards id/name to native file input without adding extra tab stops', async () => {
    const user = userEvent.setup()
    renderWithProviders(<FileUpload id="scores-upload" name="scoreFile" buttonText="Upload scores file" onFileSelect={vi.fn()} />)
    const input = document.getElementById('scores-upload') as HTMLInputElement | null
    expect(input).not.toBeNull()
    expect(input?.type).toBe('file')
    expect(input?.name).toBe('scoreFile')
    expect(input?.tabIndex).toBe(-1)
    expect(screen.getAllByRole('button')).toHaveLength(1)
    const button = screen.getByRole('button', { name: 'Upload scores file' })
    const clickSpy = vi.spyOn(input as HTMLInputElement, 'click').mockImplementation(() => {})
    await user.click(button)
    expect(clickSpy).toHaveBeenCalledTimes(1)
  })

  it('RadioGroup supports aria-labelledby and required on radio inputs', () => {
    renderWithProviders(
      <div>
        <span id="exam-type-label">Exam type</span>
        <RadioGroup
          aria-labelledby="exam-type-label"
          required
          value="midterm"
          onValueChange={vi.fn()}
          options={[
            { value: 'midterm', label: 'Midterm' },
            { value: 'final', label: 'Final' },
          ]}
        />
      </div>,
    )
    expect(screen.getByRole('radiogroup', { name: 'Exam type' })).toBeInTheDocument()
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).toBeRequired()
    }
  })

  it('Progress clamps aria-valuenow within min and max bounds', () => {
    const { rerender } = renderWithProviders(<Progress value={120} max={100} />)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
    expect(screen.getByRole('progressbar').firstElementChild).toHaveStyle({ width: '100%' })

    rerender(<Progress value={-5} max={100} />)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByRole('progressbar').firstElementChild).toHaveStyle({ width: '0%' })
  })
})
