import type { HTMLAttributes, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Inbox } from 'lucide-react'
import { cn } from '../lib/utils'

export interface EmptyProps extends HTMLAttributes<HTMLDivElement> {
  description?: ReactNode
  action?: ReactNode
  className?: string
}

export function Empty({ description, action, className, ...props }: EmptyProps) {
  const { t } = useTranslation('common')
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 py-10 text-center',
        className,
      )}
      {...props}
    >
      <Inbox className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="max-w-prose text-sm text-muted-foreground">
        {description ?? t('empty')}
      </p>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </div>
  )
}
