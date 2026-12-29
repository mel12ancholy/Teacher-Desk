import type React from 'react'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@teacher-desk/ui'
import type { SeatedStudent } from '../types'
import { buildSeatGrid } from '../seatMatrix'

export interface SeatGridProps {
  rowCount: number
  columnCount: number
  seated: readonly SeatedStudent[]
  readOnly: boolean
  dragOverSeat: string | null
  selectedSeatKey: string | null
  onDragStartSeat: (event: React.DragEvent<HTMLDivElement>, row: number, col: number) => void
  onDragEnd: () => void
  onDragOverSeat: (event: React.DragEvent<HTMLDivElement>, row: number, col: number) => void
  onDragLeaveSeat: (row: number, col: number) => void
  onDropSeat: (event: React.DragEvent<HTMLDivElement>, row: number, col: number) => void
  onClickSeat: (row: number, col: number) => void
  onKeyDownSeat: (event: React.KeyboardEvent<HTMLDivElement>, row: number, col: number) => void
}

export default function SeatGrid({
  rowCount,
  columnCount,
  seated,
  readOnly,
  dragOverSeat,
  selectedSeatKey,
  onDragStartSeat,
  onDragEnd,
  onDragOverSeat,
  onDragLeaveSeat,
  onDropSeat,
  onClickSeat,
  onKeyDownSeat,
}: SeatGridProps) {
  const { t } = useTranslation('seating')
  const grid = buildSeatGrid(seated, rowCount, columnCount)
  const nameSizeClass = columnCount > 12 ? 'text-[10px]' : columnCount > 8 ? 'text-xs' : 'text-sm'

  return (
    <div className="space-y-3">
      <div className="mx-auto w-40 rounded border border-border bg-muted px-6 py-1 text-center text-xs font-medium tracking-widest text-muted-foreground">
        {t('podium')}
      </div>
      <div className="overflow-x-auto pb-1">
        <div
          role="grid"
          className="grid min-w-full gap-1.5"
          style={{
            gridTemplateColumns: `repeat(${columnCount}, minmax(72px, 1fr))`,
          }}
        >
          {grid.map((rowItems, rIdx) =>
            rowItems.map((occupant, cIdx) => {
              const r = rIdx + 1
              const c = cIdx + 1
              const key = `${r}-${c}`
              const isDragOver = dragOverSeat === key
              const isSelected = selectedSeatKey === key
              const filled = occupant !== null
              return (
                <div
                  key={key}
                  role="gridcell"
                  data-testid={`seat-cell-${r}-${c}`}
                  draggable={!readOnly && filled}
                  tabIndex={readOnly ? -1 : 0}
                  onDragStart={(event) => onDragStartSeat(event, r, c)}
                  onDragEnd={onDragEnd}
                  onDragOver={(event) => onDragOverSeat(event, r, c)}
                  onDragLeave={() => onDragLeaveSeat(r, c)}
                  onDrop={(event) => onDropSeat(event, r, c)}
                  onClick={() => onClickSeat(r, c)}
                  onKeyDown={(event) => onKeyDownSeat(event, r, c)}
                  className={cn(
                    'relative flex min-h-20 min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-md border px-1.5 py-2 text-center transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    filled
                      ? 'border-teal-200 bg-teal-50 text-teal-950'
                      : 'border-dashed border-border bg-muted/40 text-muted-foreground',
                    !readOnly && filled && 'cursor-grab active:cursor-grabbing hover:border-teal-400',
                    !readOnly && !filled && 'cursor-pointer hover:border-teal-300 hover:bg-teal-50/50',
                    readOnly && 'cursor-default',
                    isDragOver && 'border-primary bg-teal-100 ring-2 ring-primary/40',
                    isSelected && 'border-primary bg-primary/10 ring-2 ring-primary',
                  )}
                >
                  <span className="absolute left-1 top-0.5 text-[10px] text-muted-foreground/80 tabular-nums">
                    {r}-{c}
                  </span>
                  {occupant ? (
                    <span
                      className={cn('mt-2 max-w-full truncate font-semibold', nameSizeClass)}
                      title={occupant.student_name}
                    >
                      {occupant.student_name}
                    </span>
                  ) : (
                    <Plus className="mt-2 h-4 w-4 text-muted-foreground/45" aria-hidden="true" />
                  )}
                </div>
              )
            }),
          )}
        </div>
      </div>
    </div>
  )
}
