import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, BookOpen, Clock } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Drawer,
  Empty,
  LoadingState,
  Pagination,
} from '@teacher-desk/ui'
import { useFormatters } from '@teacher-desk/i18n'
import { getHomework } from './api'
import type { ParentHomeworkItem } from '../../shared/types'
import {
  PARENT_PAGE_SIZE,
  homeworkDueStatusMessageKey,
  homeworkDueStatusVariant,
  readStorageItem,
} from '../../shared/domain'

export default function HomeworkPage() {
  const { t } = useTranslation('parent')
  const { formatDateTime } = useFormatters()
  const navigate = useNavigate()
  const parentCode = readStorageItem('parent_code')

  const [homeworks, setHomeworks] = useState<ParentHomeworkItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [detailItem, setDetailItem] = useState<ParentHomeworkItem | null>(null)

  useEffect(() => {
    if (!parentCode) return
    let cancelled = false

    setLoading(true)
    setError(false)
    getHomework(parentCode, { page, page_size: PARENT_PAGE_SIZE })
      .then((data) => {
        if (cancelled) return
        setHomeworks(data.homeworks ?? [])
        setTotal(typeof data.total === 'number' ? data.total : (data.homeworks?.length ?? 0))
      })
      .catch(() => {
        if (cancelled) return
        setHomeworks([])
        setTotal(0)
        setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [parentCode, page, reloadToken])

  const dueText = (value: string | null | undefined): string => formatDateTime(value) || '-'
  const creatorName = (value: string | null | undefined): string => value || '-'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t('parent_shell:navHomework')}
        </h1>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate('/home')}
          className="min-h-10"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('backToHome')}
        </Button>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <Card>
          <Alert variant="error" title={t('loadErrorTitle')}>
            {t('loadHomeworkError')}
          </Alert>
          <div className="mt-3 flex justify-center">
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              {t('common:retry')}
            </Button>
          </div>
        </Card>
      ) : homeworks.length === 0 ? (
        <Card noPadding>
          <Empty description={t('emptyHomework')} />
        </Card>
      ) : (
        <div className="space-y-3" data-testid="homework-list">
          {homeworks.map((item) => (
            <Card
              key={item.id}
              noPadding
              onClick={() => setDetailItem(item)}
              className="cursor-pointer transition-colors hover:bg-muted/40 motion-reduce:transition-none"
            >
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-semibold leading-snug text-foreground">{item.title}</h2>
                  <Badge variant={homeworkDueStatusVariant(item.due_date)}>
                    {t(homeworkDueStatusMessageKey(item.due_date))}
                  </Badge>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                  {item.subject_name ? (
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      {item.subject_name}
                    </span>
                  ) : null}
                  {item.due_date ? (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {dueText(item.due_date)}
                    </span>
                  ) : null}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {t('creatorLine', { name: creatorName(item.creator_name) })}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10"
                    onClick={(event) => {
                      event.stopPropagation()
                      setDetailItem(item)
                    }}
                  >
                    {t('viewDetail')}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {!loading && !error && total > 0 ? (
        <Pagination
          page={page}
          pageSize={PARENT_PAGE_SIZE}
          total={total}
          onPageChange={(nextPage) => setPage(nextPage)}
          className="rounded-lg border border-border bg-card p-3"
        />
      ) : null}

      <Drawer
        open={detailItem !== null}
        onOpenChange={(open) => {
          if (!open) setDetailItem(null)
        }}
        title={detailItem?.title ?? ''}
        className="w-full sm:max-w-lg"
      >
        {detailItem ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {detailItem.subject_name ? (
                <Badge variant="secondary">{detailItem.subject_name}</Badge>
              ) : null}
              <Badge variant={homeworkDueStatusVariant(detailItem.due_date)}>
                {t(homeworkDueStatusMessageKey(detailItem.due_date))}
              </Badge>
            </div>
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>{t('dueDateLine', { date: dueText(detailItem.due_date) })}</p>
              <p>{t('creatorLine', { name: creatorName(detailItem.creator_name) })}</p>
            </div>
            <hr className="border-border" />
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">
                {t('homeworkContentHeading')}
              </h3>
              <p className="whitespace-pre-wrap text-sm leading-7 text-foreground">
                {detailItem.content || t('noContent')}
              </p>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
