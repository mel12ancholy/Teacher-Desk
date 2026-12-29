import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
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
import { getNotifications } from './api'
import type { ParentNotificationItem } from '../../shared/types'
import {
  PARENT_PAGE_SIZE,
  notificationPriorityMessageKey,
  notificationPriorityVariant,
  readStorageItem,
} from '../../shared/domain'

export default function NotificationsPage() {
  const { t } = useTranslation('parent')
  const { formatDateTime } = useFormatters()
  const navigate = useNavigate()
  const parentCode = readStorageItem('parent_code')

  const [notifications, setNotifications] = useState<ParentNotificationItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [detailItem, setDetailItem] = useState<ParentNotificationItem | null>(null)

  useEffect(() => {
    if (!parentCode) return
    let cancelled = false

    setLoading(true)
    setError(false)
    getNotifications(parentCode, { page, page_size: PARENT_PAGE_SIZE })
      .then((data) => {
        if (cancelled) return
        setNotifications(data.notifications ?? [])
        setTotal(
          typeof data.total === 'number' ? data.total : (data.notifications?.length ?? 0),
        )
      })
      .catch(() => {
        if (cancelled) return
        setNotifications([])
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

  const creatorName = (value: string | null | undefined): string => value || '-'
  const timeText = (value: string | null | undefined): string => formatDateTime(value) || '-'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t('parent_shell:navNotifications')}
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
            {t('loadNotificationsError')}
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
      ) : notifications.length === 0 ? (
        <Card noPadding>
          <Empty description={t('emptyNotifications')} />
        </Card>
      ) : (
        <div className="space-y-3" data-testid="notifications-list">
          {notifications.map((item) => (
            <Card
              key={item.id}
              noPadding
              onClick={() => setDetailItem(item)}
              className={`cursor-pointer transition-colors hover:bg-muted/40 motion-reduce:transition-none ${
                item.is_pinned ? 'border-l-4 border-l-amber-500' : ''
              }`}
            >
              <div className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.is_pinned ? <Badge variant="warning">{t('pinned')}</Badge> : null}
                    <Badge variant={notificationPriorityVariant(item.priority)}>
                      {t(notificationPriorityMessageKey(item.priority))}
                    </Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {timeText(item.created_at)}
                  </span>
                </div>
                <h2 className="mt-2.5 text-base font-semibold leading-snug text-foreground">
                  {item.title}
                </h2>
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
              {detailItem.is_pinned ? <Badge variant="warning">{t('pinned')}</Badge> : null}
              <Badge variant={notificationPriorityVariant(detailItem.priority)}>
                {t(notificationPriorityMessageKey(detailItem.priority))}
              </Badge>
            </div>
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>{t('creatorLine', { name: creatorName(detailItem.creator_name) })}</p>
              <p>{t('publishTimeLine', { time: timeText(detailItem.created_at) })}</p>
            </div>
            <hr className="border-border" />
            <div className="whitespace-pre-wrap text-sm leading-7 text-foreground">
              {detailItem.content || t('noContent')}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
