import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../lib/utils'

export type AlertVariant = 'info' | 'success' | 'warning' | 'error'

export interface AlertProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  variant?: AlertVariant
  title?: ReactNode
  children?: ReactNode
  className?: string
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  info: 'border-blue-200 bg-blue-50 text-blue-800',
  success: 'border-green-200 bg-green-50 text-green-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-800',
  error: 'border-red-200 bg-red-50 text-red-800',
}

export function Alert({
  variant = 'info',
  title,
  children,
  className,
  role,
  ...props
}: AlertProps) {
  return (
    <div
      role={role ?? 'alert'}
      className={cn('rounded-md border px-4 py-3 text-sm', VARIANT_CLASSES[variant], className)}
      {...props}
    >
      {title !== undefined && title !== null ? (
        <div className="font-medium">{title}</div>
      ) : null}
      {children !== undefined && children !== null ? (
        <div className={cn(title !== undefined && title !== null && 'mt-1')}>{children}</div>
      ) : null}
    </div>
  )
}
