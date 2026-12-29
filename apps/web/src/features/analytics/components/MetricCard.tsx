import type { ReactNode } from 'react'

export type MetricTone = 'default' | 'primary' | 'success' | 'warning' | 'destructive' | 'muted'

const TONE_CLASSES: Record<MetricTone, string> = {
  default: 'text-foreground',
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
  muted: 'text-muted-foreground',
}

export interface MetricCardProps {
  label: ReactNode
  value: ReactNode
  tone?: MetricTone
  className?: string
}

export function MetricCard({ label, value, tone = 'default', className }: MetricCardProps) {
  return (
    <div className={`rounded-lg border border-border bg-card p-4 shadow-sm ${className ?? ''}`}>
      <div className={`text-2xl font-semibold tabular-nums ${TONE_CLASSES[tone]}`}>{value}</div>
      <div className="mt-1 text-sm text-muted-foreground">{label}</div>
    </div>
  )
}
