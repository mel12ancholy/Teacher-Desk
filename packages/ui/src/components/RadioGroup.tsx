import { useId, type ReactNode } from 'react'
import { cn } from '../lib/utils'

export interface RadioOption {
  value: string
  label: ReactNode
  disabled?: boolean
}

export interface RadioGroupProps {
  value: string
  onValueChange: (value: string) => void
  options: RadioOption[]
  direction?: 'horizontal' | 'vertical'
  name?: string
  disabled?: boolean
  required?: boolean
  id?: string
  className?: string
  'aria-label'?: string
  'aria-labelledby'?: string
}

export function RadioGroup({
  value,
  onValueChange,
  options,
  direction = 'horizontal',
  name,
  disabled,
  required,
  id,
  className,
  'aria-labelledby': ariaLabelledby,
  ...ariaProps
}: RadioGroupProps) {
  const generatedName = useId()
  const groupName = name ?? generatedName

  return (
    <div
      id={id}
      role="radiogroup"
      aria-labelledby={ariaLabelledby}
      aria-required={required || undefined}
      className={cn(
        'flex gap-4',
        direction === 'vertical' ? 'flex-col' : 'flex-row flex-wrap items-center',
        className,
      )}
      {...ariaProps}
    >
      {options.map((option) => {
        const optionDisabled = Boolean(disabled || option.disabled)
        return (
          <label
            key={option.value}
            className={cn(
              'inline-flex items-center gap-2 text-sm text-foreground',
              optionDisabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
            )}
          >
            <input
              type="radio"
              name={groupName}
              value={option.value}
              checked={value === option.value}
              disabled={optionDisabled}
              required={required}
              onChange={() => onValueChange(option.value)}
              className="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span>{option.label}</span>
          </label>
        )
      })}
    </div>
  )
}
