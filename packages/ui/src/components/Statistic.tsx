import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../lib/utils'

export interface StatisticProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title' | 'prefix'> {
  title: ReactNode
  value: ReactNode
  prefix?: ReactNode
  suffix?: ReactNode
  className?: string
}

export function Statistic({
  title,
  value,
  prefix,
  suffix,
  className,
  ...props
}: StatisticProps) {
  return (
    <div
      className={cn('rounded-lg border border-border bg-card p-4', className)}
      {...props}
    >
      <div className="text-sm text-muted-foreground">{title}</div>
      <div className="mt-1 flex flex-wrap items-baseline gap-1 text-2xl font-semibold tabular-nums text-foreground">
        {prefix !== undefined && prefix !== null ? (
          <span className="text-base font-normal text-muted-foreground">{prefix}</span>
        ) : null}
        <span>{value}</span>
        {suffix !== undefined && suffix !== null ? (
          <span className="text-sm font-normal text-muted-foreground">{suffix}</span>
        ) : null}
      </div>
    </div>
  )
}
