import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '../lib/utils'

export interface TabItem {
  value: string
  label: ReactNode
  content: ReactNode
}

export interface TabsProps {
  value: string
  onValueChange: (value: string) => void
  items: TabItem[]
  className?: string
}

export function Tabs({ value, onValueChange, items, className }: TabsProps) {
  const baseId = useId()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const activeValue = items.some((item) => item.value === value) ? value : (items[0]?.value ?? '')

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (items.length === 0) return
    let nextIndex: number | null = null
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (index + 1) % items.length
        break
      case 'ArrowLeft':
        nextIndex = (index - 1 + items.length) % items.length
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = items.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    const nextItem = items[nextIndex]
    if (!nextItem) return
    tabRefs.current[nextIndex]?.focus()
    onValueChange(nextItem.value)
  }

  return (
    <div className={cn('w-full', className)}>
      <div
        role="tablist"
        className="flex flex-wrap items-center gap-1 border-b border-border"
      >
        {items.map((item, index) => {
          const active = item.value === activeValue
          return (
            <button
              key={item.value}
              ref={(el) => {
                tabRefs.current[index] = el
              }}
              id={`${baseId}-tab-${item.value}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${baseId}-panel-${item.value}`}
              tabIndex={active ? 0 : -1}
              onClick={() => onValueChange(item.value)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={cn(
                '-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                active
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {item.label}
            </button>
          )
        })}
      </div>
      {items.map((item) => {
        const active = item.value === activeValue
        return (
          <div
            key={item.value}
            id={`${baseId}-panel-${item.value}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${item.value}`}
            hidden={!active}
            className="pt-4 focus-visible:outline-none"
          >
            {item.content}
          </div>
        )
      })}
    </div>
  )
}
