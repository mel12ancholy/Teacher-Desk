import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '../lib/utils'
import { Button } from './Button'

export interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  pageSizeOptions?: number[]
  className?: string
}

type PageItem = number | 'ellipsis'

function buildPageItems(current: number, totalPages: number): PageItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1)
  }
  const candidates = [1, current - 1, current, current + 1, totalPages]
    .filter((value) => value >= 1 && value <= totalPages)
  const uniqueSorted = [...new Set(candidates)].sort((a, b) => a - b)
  const items: PageItem[] = []
  for (let index = 0; index < uniqueSorted.length; index += 1) {
    const value = uniqueSorted[index]
    const previous = index > 0 ? uniqueSorted[index - 1] : undefined
    if (previous !== undefined && value - previous > 1) {
      items.push('ellipsis')
    }
    items.push(value)
  }
  return items
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
  className,
}: PaginationProps) {
  const { t } = useTranslation('common')
  const safeTotal = Number.isFinite(total) ? Math.max(0, total) : 0
  const safePageSize = Number.isFinite(pageSize) ? Math.max(1, pageSize) : 1
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize))
  const currentPage = Math.min(
    Math.max(1, Number.isFinite(page) ? Math.trunc(page) : 1),
    totalPages,
  )
  const showPageNumbers = safeTotal > 0 && totalPages > 1
  const pageItems = buildPageItems(currentPage, totalPages)
  const sizeOptions = pageSizeOptions.includes(pageSize)
    ? pageSizeOptions
    : [pageSize, ...pageSizeOptions]

  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3', className)}>
      <div className="text-sm text-muted-foreground tabular-nums">
        {t('paginationTotal', { count: safeTotal })}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('prev')}</span>
        </Button>
        {showPageNumbers
          ? pageItems.map((item, index) =>
              typeof item === 'number' ? (
                <Button
                  key={item}
                  type="button"
                  variant={item === currentPage ? 'default' : 'outline'}
                  size="sm"
                  aria-current={item === currentPage ? 'page' : undefined}
                  onClick={() => onPageChange(item)}
                >
                  {item}
                </Button>
              ) : (
                <span
                  key={`ellipsis-${index}`}
                  className="px-1 text-sm text-muted-foreground"
                  aria-hidden="true"
                >
                  ...
                </span>
              ),
            )
          : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
        >
          <span>{t('next')}</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        {onPageSizeChange ? (
          <select
            aria-label={t('pageSize')}
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            className="ml-1 h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {sizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        ) : null}
      </div>
    </div>
  )
}
