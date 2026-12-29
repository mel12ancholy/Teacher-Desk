import type { ComponentPropsWithoutRef, FormEvent, ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/utils'
import { Button } from './Button'

type DialogContentProps = ComponentPropsWithoutRef<typeof DialogPrimitive.Content>

export interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  className?: string
  modal?: boolean
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void
  formId?: string
  onInteractOutside?: DialogContentProps['onInteractOutside']
  onEscapeKeyDown?: DialogContentProps['onEscapeKeyDown']
  onOpenAutoFocus?: DialogContentProps['onOpenAutoFocus']
  onCloseAutoFocus?: DialogContentProps['onCloseAutoFocus']
  'aria-describedby'?: string
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  modal,
  onSubmit,
  formId,
  onInteractOutside,
  onEscapeKeyDown,
  onOpenAutoFocus,
  onCloseAutoFocus,
  'aria-describedby': ariaDescribedby,
}: DialogProps) {
  const { t } = useTranslation('common')
  const hasDescription = description !== undefined && description !== null && description !== ''
  const wrapForm = Boolean(onSubmit || formId)

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit?.(event)
  }

  const bodyContent =
    children !== undefined && children !== null ? (
      <div className="flex-1 overflow-y-auto px-6 py-4">{children}</div>
    ) : null
  const footerContent = footer ? (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-6 py-4">
      {footer}
    </div>
  ) : null

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="dialog-overlay"
          className="fixed inset-0 z-50 bg-black/50"
        />
        <DialogPrimitive.Content
          data-slot="dialog-content"
          aria-describedby={ariaDescribedby}
          onInteractOutside={onInteractOutside}
          onEscapeKeyDown={onEscapeKeyDown}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border bg-card text-foreground shadow-lg focus:outline-none',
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
