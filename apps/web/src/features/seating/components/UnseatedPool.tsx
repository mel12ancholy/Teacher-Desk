import type React from 'react'
import { useTranslation } from 'react-i18next'
import { Badge, Button, Card, Empty, cn } from '@teacher-desk/ui'
import type { StudentRef } from '../types'

export interface UnseatedPoolProps {
  students: readonly StudentRef[]
  readOnly: boolean
  selectedPoolIndex: number | null
  hasSelectedSeat: boolean
  onMoveSelectedToPool: () => void
  onDragStartItem: (event: React.DragEvent<HTMLDivElement>, index: number) => void
  onDragEnd: () => void
  onDragOverPool: (event: React.DragEvent<HTMLDivElement>) => void
  onDropPool: (event: React.DragEvent<HTMLDivElement>) => void
  onClickItem: (index: number) => void
  onKeyDownItem: (event: React.KeyboardEvent<HTMLDivElement>, index: number) => void
}

export default function UnseatedPool({
  students,
  readOnly,
  selectedPoolIndex,
  hasSelectedSeat,
  onMoveSelectedToPool,
  onDragStartItem,
  onDragEnd,
  onDragOverPool,
  onDropPool,
  onClickItem,
  onKeyDownItem,
}: UnseatedPoolProps) {
  const { t } = useTranslation('seating')

  return (
    <Card
      title={t('unseatedTitle', { count: students.length })}
      extra={
        <Badge variant={readOnly ? 'outline' : 'secondary'}>
          {readOnly ? t('readonlyTag') : t('draggableTag')}
        </Badge>
      }
      className="h-full"
    >
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t('clickToPlaceHint')}</p>
        {hasSelectedSeat && !readOnly ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full"
            onClick={onMoveSelectedToPool}
          >
            {t('moveToUnseatedButton')}
          </Button>
        ) : null}
        <div
          data-testid="unseated-pool"
          onDragOver={onDragOverPool}
          onDrop={onDropPool}
          className={cn(
            'min-h-72 rounded-md border border-dashed p-2 transition-colors motion-reduce:transition-none',
            readOnly ? 'border-border bg-muted/30' : 'border-teal-200 bg-teal-50/30',
          )}
        >
          {students.length === 0 ? (
            <Empty description={t('unseatedEmpty')} className="py-8" />
          ) : (
            <div className="flex flex-col gap-1.5">
              {students.map((stu, index) => (
                <div
                  key={`${stu.student_id ?? 'ext'}-${stu.student_name}-${index}`}
                  role="button"
                  tabIndex={readOnly ? -1 : 0}
                  draggable={!readOnly}
                  data-index={index}
                  onDragStart={(event) => onDragStartItem(event, index)}
                  onDragEnd={onDragEnd}
                  onClick={() => onClickItem(index)}
                  onKeyDown={(event) => onKeyDownItem(event, index)}
                  className={cn(
                    'truncate rounded-md border px-3 py-2 text-center text-sm font-medium select-none transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    readOnly
                      ? 'cursor-default border-border bg-muted/60 text-muted-foreground'
                      : 'cursor-grab border-teal-200 bg-teal-50 text-teal-900 hover:border-teal-400 hover:bg-teal-100/70 active:cursor-grabbing',
                    selectedPoolIndex === index && 'ring-2 ring-primary border-primary',
                  )}
                >
                  {stu.student_name}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
