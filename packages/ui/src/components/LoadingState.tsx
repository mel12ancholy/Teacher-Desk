import type { HTMLAttributes, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { cn } from '../lib/utils'

export interface LoadingStateProps extends HTMLAttributes<HTMLDivElement> {
  text?: ReactNode
  className?: string
}

export function LoadingState({ text, className, ...props }: LoadingStateProps) {
  const { t } = useTranslation('common')
  return (
    <div
      role="status"
      className={cn(
        'flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground',
        className,
      )}
      {...props}
    >
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      <span>{text ?? t('loading')}</span>
    </div>
  )
}
