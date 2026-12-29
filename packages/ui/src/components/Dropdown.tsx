import { isValidElement, type ReactNode } from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { cn } from '../lib/utils'
import { Button } from './Button'

export interface DropdownItem {
  label: ReactNode
  onSelect: () => void
  icon?: ReactNode
  danger?: boolean
}

export interface DropdownProps {
  trigger: ReactNode
  items: DropdownItem[]
  align?: 'start' | 'center' | 'end'
  className?: string
}

export function Dropdown({ trigger, items, align = 'end', className }: DropdownProps) {
  return (
    <DropdownMenuPrimitive.Root modal={false}>
      {isValidElement(trigger) ? (
        <DropdownMenuPrimitive.Trigger asChild>{trigger}</DropdownMenuPrimitive.Trigger>
      ) : (
        <DropdownMenuPrimitive.Trigger asChild>
          <Button type="button" variant="outline">
            {trigger}
          </Button>
        </DropdownMenuPrimitive.Trigger>
      )}
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align={align}
          sideOffset={4}
          className={cn(
            'z-50 min-w-[10rem] rounded-md border border-border bg-card p-1 text-foreground shadow-md focus:outline-none',
            className,
          )}
        >
          {items.map((item, index) => (
            <DropdownMenuPrimitive.Item
              key={index}
              onSelect={() => item.onSelect()}
              className={cn(
                'relative flex cursor-pointer select-none items-center gap-2 rounded px-2.5 py-1.5 text-sm outline-none transition-colors focus:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
                item.danger ? 'text-destructive focus:bg-destructive/10' : 'text-foreground',
              )}
            >
              {item.icon ? (
                <span className="inline-flex shrink-0 items-center" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              <span>{item.label}</span>
            </DropdownMenuPrimitive.Item>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  )
}
