import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../lib/utils'

export interface DescriptionItem {
  label: ReactNode
  children: ReactNode
}

export interface DescriptionsProps extends HTMLAttributes<HTMLDListElement> {
  items: DescriptionItem[]
  columns?: 1 | 2 | 3 | 4
  className?: string
}

const COLUMN_CLASSES: Record<1 | 2 | 3 | 4, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
}

export function Descriptions({
  items,
  columns = 3,
  className,
  ...props
}: DescriptionsProps) {
  return (
    <dl
      className={cn(
        'grid gap-4 rounded-lg border border-border bg-card p-4',
        COLUMN_CLASSES[columns],
        className,
      )}
      {...props}
    >
      {items.map((item, index) => (
        <div key={index} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="mt-1 text-sm text-foreground">{item.children}</dd>
        </div>
      ))}
    </dl>
  )
}
