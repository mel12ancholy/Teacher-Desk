import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../lib/utils'

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode
  extra?: ReactNode
  children: ReactNode
  className?: string
  noPadding?: boolean
}

export function Card({
  title,
  extra,
  children,
  className,
  noPadding = false,
  ...props
}: CardProps) {
  const hasHeader = title !== undefined && title !== null || extra !== undefined && extra !== null
  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-card text-foreground shadow-sm',
        className,
      )}
      {...props}
    >
      {hasHeader ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="text-base font-medium text-foreground">{title}</div>
          {extra ? <div className="flex items-center gap-2">{extra}</div> : null}
        </div>
      ) : null}
      <div className={cn(!noPadding && 'p-4')}>{children}</div>
    </div>
  )
}
