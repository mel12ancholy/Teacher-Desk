import { forwardRef, type InputHTMLAttributes } from 'react'
import { cn } from '../lib/utils'

export type CheckboxProps = InputHTMLAttributes<HTMLInputElement>

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, type = 'checkbox', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'h-4 w-4 shrink-0 rounded border border-input accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
)

Checkbox.displayName = 'Checkbox'
