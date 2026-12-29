import { forwardRef, type InputHTMLAttributes } from 'react'
import { cn } from '../lib/utils'

export type InputProps = InputHTMLAttributes<HTMLInputElement>

export const inputClassName =
  'flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50'

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(inputClassName, className)}
      {...props}
    />
  ),
)

Input.displayName = 'Input'
