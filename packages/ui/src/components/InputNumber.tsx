import {
  forwardRef,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
} from 'react'
import { cn } from '../lib/utils'
import { inputClassName } from './Input'

export interface InputNumberProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'type' | 'min' | 'max' | 'step'
  > {
  value: number | null
  onChange: (value: number | null) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  placeholder?: string
}

// Complete numeric literals only; trailing-decimal ('8.') and sign-only ('-') inputs stay as drafts.
const COMPLETE_NUMBER_PATTERN = /^[+-]?(?:\d+|\d+\.\d+|\.\d+)(?:[eE][+-]?\d+)?$/

function valueToDraft(value: number | null): string {
  return value === null ? '' : String(value)
}

export const InputNumber = forwardRef<HTMLInputElement, InputNumberProps>(
  ({ className, value, onChange, min, max, step, disabled, placeholder, onBlur, ...props }, ref) => {
    const [draft, setDraft] = useState<string>(() => valueToDraft(value))
    const lastKnownValueRef = useRef<number | null>(value)

    // Sync draft when the parent changes `value` externally (differs from what we last emitted).
    // Using render-time state adjustment avoids clobbering partial drafts on parent re-renders.
    if (value !== lastKnownValueRef.current) {
      lastKnownValueRef.current = value
      setDraft(valueToDraft(value))
    }

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value
      setDraft(raw)
      const trimmed = raw.trim()
      if (trimmed === '') {
        lastKnownValueRef.current = null
        onChange(null)
        return
      }
      if (COMPLETE_NUMBER_PATTERN.test(trimmed)) {
        const parsed = Number(trimmed)
        if (Number.isFinite(parsed)) {
          lastKnownValueRef.current = parsed
          onChange(parsed)
        }
      }
    }

    const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
      const trimmed = draft.trim()
      if (trimmed !== '' && !COMPLETE_NUMBER_PATTERN.test(trimmed)) {
        setDraft(valueToDraft(value))
      }
      onBlur?.(event)
    }

    return (
      <input
        ref={ref}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value ?? undefined}
        value={draft}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        placeholder={placeholder}
        onChange={handleChange}
        onBlur={handleBlur}
        className={cn(inputClassName, 'tabular-nums', className)}
        {...props}
      />
    )
  },
)

InputNumber.displayName = 'InputNumber'
