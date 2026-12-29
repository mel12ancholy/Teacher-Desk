import type { ComponentPropsWithoutRef, FormEvent, ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/utils'
import { Button } from './Button'

type DrawerContentProps = ComponentPropsWithoutRef<typeof DialogPrimitive.Content>

export interface DrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  side?: 'left' | 'right'
  className?: string
  modal?: boolean
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void
  formId?: string
  onInteractOutside?: DrawerContentProps['onInteractOutside']
  onEscapeKeyDown?: DrawerContentProps['onEscapeKeyDown']
  onOpenAutoFocus?: DrawerContentProps['onOpenAutoFocus']
  onCloseAutoFocus?: DrawerContentProps['onCloseAutoFocus']
  'aria-describedby'?: string
}

export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  side = 'right',
  className,
  modal,
  onSubmit,
  formId,
  onInteractOutside,
  onEscapeKeyDown,
  onOpenAutoFocus,
  onCloseAutoFocus,
  'aria-describedby': ariaDescribedby,
}: DrawerProps) {
  const { t } = useTranslation('common')
  const hasDescription = description !== undefined && description !== null && description !== ''
  const wrapForm = Boolean(onSubmit || formId)

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit?.(event)
  }

  const bodyContent = <div className="flex-1 overflow-y-auto px-6 py-4">{children}</div>
  const footerContent = footer ? (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-6 py-4">
      {footer}
    </div>
  ) : null

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="drawer-overlay"
          className="fixed inset-0 z-50 bg-black/50"
        />
        <DialogPrimitive.Content
          data-slot="drawer-content"
          aria-describedby={ariaDescribedby}
          onInteractOutside={onInteractOutside}
          onEscapeKeyDown={onEscapeKeyDown}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(
            'fixed inset-y-0 z-50 flex w-full max-w-md flex-col bg-card text-foreground shadow-lg focus:outline-none',
            side === 'left' ? 'left-0 border-r border-border' : 'right-0 border-l border-border',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
            <div className="min-w-0 space-y-1">
              <DialogPrimitive.Title className="text-base font-semibold text-foreground">
                {title}
              </DialogPrimitive.Title>
              {hasDescription ? (
                <DialogPrimitive.Description className="text-sm text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('close')} className="-mr-2 -mt-1 shrink-0">
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DialogPrimitive.Close>
          </div>
          {wrapForm ? (
            <form
              id={formId}
              onSubmit={handleFormSubmit}
              className="flex min-h-0 flex-1 flex-col"
            >
              {bodyContent}
              {footerContent}
            </form>
          ) : (
            <>
              {bodyContent}
              {footerContent}
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
