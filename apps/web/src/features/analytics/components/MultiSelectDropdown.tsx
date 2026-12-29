import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, Checkbox } from '@teacher-desk/ui'

export interface MultiSelectOption {
  value: string
  label: string
}

export interface MultiSelectDropdownProps {
  options: MultiSelectOption[]
  selectedValues: string[]
  onChange: (values: string[]) => void
  placeholder: string
  ariaLabel: string
  selectAllLabel: string
  clearLabel: string
  formatSelectedCount: (count: number) => string
  disabled?: boolean
  className?: string
}

export function MultiSelectDropdown({
  options,
  selectedValues,
  onChange,
  placeholder,
  ariaLabel,
  selectAllLabel,
  clearLabel,
  formatSelectedCount,
  disabled = false,
  className,
}: MultiSelectDropdownProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (rootRef.current && target && !rootRef.current.contains(target)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const toggleValue = (value: string) => {
    if (selectedValues.includes(value)) {
      onChange(selectedValues.filter((v) => v !== value))
    } else {
      onChange([...selectedValues, value])
    }
  }

  return (
    <div ref={rootRef} className={`relative inline-block ${className ?? ''}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="true"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-9 w-full min-w-48 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className="truncate">
          {selectedValues.length > 0 ? formatSelectedCount(selectedValues.length) : placeholder}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="group"
          aria-label={ariaLabel}
          className="absolute left-0 z-30 mt-1 w-64 rounded-md border border-border bg-card p-2 text-card-foreground shadow-md"
        >
          <div className="mb-2 flex items-center gap-2 border-b border-border pb-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onChange(options.map((o) => o.value))}
            >
              {selectAllLabel}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange([])}>
              {clearLabel}
            </Button>
          </div>
          <div className="max-h-60 space-y-1 overflow-y-auto">
            {options.map((opt) => (
              <label
                key={opt.value}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-foreground hover:bg-muted"
              >
                <Checkbox
                  checked={selectedValues.includes(opt.value)}
                  onChange={() => toggleValue(opt.value)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
