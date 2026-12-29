import {
  forwardRef,
  type HTMLAttributes,
  type TableHTMLAttributes,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from 'react'
import { cn } from '../lib/utils'

export type TableProps = TableHTMLAttributes<HTMLTableElement>

export const Table = forwardRef<HTMLTableElement, TableProps>(
  ({ className, children, ...props }, ref) => (
    <div className="w-full overflow-x-auto">
      <table
        ref={ref}
        className={cn('w-full caption-bottom text-sm text-foreground', className)}
        {...props}
      >
        {children}
      </table>
    </div>
  ),
)
Table.displayName = 'Table'

export type THeadProps = HTMLAttributes<HTMLTableSectionElement>
export const THead = forwardRef<HTMLTableSectionElement, THeadProps>(
  ({ className, ...props }, ref) => (
    <thead
      ref={ref}
      className={cn('border-b border-border bg-muted/60 text-foreground', className)}
      {...props}
    />
  ),
)
THead.displayName = 'THead'

export type TBodyProps = HTMLAttributes<HTMLTableSectionElement>
export const TBody = forwardRef<HTMLTableSectionElement, TBodyProps>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn('divide-y divide-border', className)} {...props} />
  ),
)
TBody.displayName = 'TBody'

export type TRProps = HTMLAttributes<HTMLTableRowElement>
export const TR = forwardRef<HTMLTableRowElement, TRProps>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        'border-b border-border transition-colors hover:bg-muted/40 motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  ),
)
TR.displayName = 'TR'

export type THProps = ThHTMLAttributes<HTMLTableCellElement>
export const TH = forwardRef<HTMLTableCellElement, THProps>(
  ({ className, ...props }, ref) => (
    <th
      ref={ref}
      className={cn(
        'h-10 whitespace-nowrap px-3 text-left align-middle text-sm font-medium text-foreground',
        className,
      )}
      {...props}
    />
  ),
)
TH.displayName = 'TH'

export type TDProps = TdHTMLAttributes<HTMLTableCellElement>
export const TD = forwardRef<HTMLTableCellElement, TDProps>(
  ({ className, ...props }, ref) => (
    <td
      ref={ref}
      className={cn('px-3 py-2.5 align-middle tabular-nums', className)}
      {...props}
    />
  ),
)
TD.displayName = 'TD'
