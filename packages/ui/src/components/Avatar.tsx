import { useState, type ReactNode } from 'react'
import { cn } from '../lib/utils'

export interface AvatarProps {
  src?: string
  fallback: ReactNode
  alt?: string
  className?: string
}

export function Avatar({ src, fallback, alt, className }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const showImage = Boolean(src) && failedSrc !== src
  const baseClass = cn(
    'inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-medium text-muted-foreground',
    className,
  )

  if (showImage && src) {
    return (
      <img
        src={src}
        alt={alt ?? ''}
        onError={() => setFailedSrc(src)}
        className={cn(baseClass, 'object-cover')}
      />
    )
  }

  return <span className={baseClass}>{fallback}</span>
}
