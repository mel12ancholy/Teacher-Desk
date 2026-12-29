import type { HTMLAttributes } from 'react'
import { cn } from '../lib/utils'

export interface ProgressProps extends HTMLAttributes<HTMLDivElement> {
  value: number
  max?: number
  min?: number
  className?: string
}

export function Progress({ value, max = 100, min = 0, className, ...props }: ProgressProps) {
  const safeMin = Number.isFinite(min) ? min : 0
  const safeMax = max > safeMin ? max : safeMin + 100
  const clampedValue = Math.min(safeMax, Math.max(safeMin, value))
  const percent = ((clampedValue - safeMin) / (safeMax - safeMin)) * 100

  return (
    <div
      role="progressbar"
      aria-valuenow={clampedValue}
      aria-valuemin={safeMin}
      aria-valuemax={safeMax}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)}
      {...props}
    >
      <div
        className="h-full rounded-full bg-primary transition-all motion-reduce:transition-none"
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}
