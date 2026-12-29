import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDateTime } from '@teacher-desk/i18n'
import {
  Alert,
  Badge,
  Button,
  Dialog,
  FormField,
  PageHeader,
  Pagination,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  toast,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import {
  deleteNotification,
  getNotification,
  listClasses,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './api'
import { resolveErrorMessage } from './errorDetail'
import {
  canManageNotification,
  filterNotifications,
  getPriorityMeta,
  resolveOwnClassId,
} from './notificationsLogic'
import type {
  ClassItem,
  NotificationItem,
  ReadFilter,
  ScopeFilter,
} from './types'
import NotificationFormDialog from './components/NotificationFormDialog'

const PAGE_SIZE = 20

export default function NotificationsPage() {
  const { t } = useTranslation('notifications')
  const { t: tc } = useTranslation('common')

  const isAdmin = useAuthStore((s) => s.isAdmin)
  const isClassTeacher = useAuthStore((s) => s.isClassTeacher)
  const isTeacher = useAuthStore((s) => s.isTeacher)
  const isStaff = isAdmin || isClassTeacher || isTeacher
  const userInfo = useAuthStore((s) => s.userInfo)
  const userId = userInfo?.id
  const ownClassId = resolveOwnClassId(userInfo?.class_id)

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [items, setItems] = useState<NotificationItem[]>([])
  const [total, setTotal] = useState(0)
  const [unreadCount, setUnreadCount] = useState(0)
  const [page, setPage] = useState(1)

  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all')
  const [readFilter, setReadFilter] = useState<ReadFilter>('all')
  const [pageError, setPageError] = useState<string | null>(null)
  const [markingAll, setMarkingAll] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [editingNotification, setEditingNotification] =
    useState<NotificationItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailItem, setDetailItem] = useState<NotificationItem | null>(null)

  const listSeqRef = useRef(0)
  const detailSeqRef = useRef(0)
  const editSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const pageRef = useRef(page)
  pageRef.current = page

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const loadList = useCallback(
    async (
      targetPage: number,
    ): Promise<{ total: number; data: NotificationItem[] } | null> => {
      const seq = ++listSeqRef.current
      try {
        const res = await listNotifications({ page: targetPage, page_size: PAGE_SIZE })
        const data = Array.isArray(res?.data) ? res.data : []
        const nextTotal = typeof res?.total === 'number' ? res.total : 0
        if (seq !== listSeqRef.current || !mountedRef.current) return null
        setItems(data)
        setTotal(nextTotal)
        setUnreadCount(typeof res?.unread_count === 'number' ? res.unread_count : 0)
        setPageError(null)
        return { total: nextTotal, data }
      } catch (error) {
        if (seq !== listSeqRef.current || !mountedRef.current) return null
        setItems([])
        setTotal(0)
        setUnreadCount(0)
        setPageError(resolveErrorMessage(error, t('listLoadFailed')))
        return null
      }
    },
    [t],
  )

  useEffect(() => {
    void loadList(page)
  }, [page, loadList])

  useEffect(() => {
    let cancelled = false
    listClasses()
      .then((list) => {
        if (!cancelled) setClasses(Array.isArray(list) ? list : [])
      })
      .catch(() => {
        // Class names optional for display; global interceptor handles request toast.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const reloadCurrentPage = async () => {
    const targetPage = pageRef.current
    const res = await loadList(targetPage)
    if (!res || !mountedRef.current || pageRef.current !== targetPage) return
    // Converge out-of-range page after total shrinks; [page] effect fetches maxPage once.
    const maxPage = Math.max(1, Math.ceil(res.total / PAGE_SIZE))
    if (targetPage > maxPage) {
      setPage(maxPage)
    } else if (targetPage > 1 && res.data.length === 0 && res.total > 0) {
      setPage(Math.max(1, targetPage - 1))
    }
  }

  const canManage = useCallback(
    (item: NotificationItem) =>
      canManageNotification(item, { isAdmin, isStaff, userId }),
    [isAdmin, isStaff, userId],
  )

  const scopeText = useCallback(
    (n: { class_id?: number | null; class_name?: string | null }) => {
      if (n.class_id === null || n.class_id === undefined) return t('schoolScopeBadge')
      return (
        n.class_name ??
        classes.find((c) => c.id === n.class_id)?.name ??
        t('classScopeBadge')
      )
    },
    [classes, t],
  )

  const handleView = async (item: NotificationItem) => {
    const seq = ++detailSeqRef.current
    try {
      const detail = await getNotification(item.id)
      if (seq !== detailSeqRef.current || !mountedRef.current) return
      setDetailItem(detail)
      setDetailOpen(true)
      if (!detail.is_read) {
        try {
          await markNotificationRead(item.id)
          if (!mountedRef.current) return
          setDetailItem((prev) =>
            prev && prev.id === item.id ? { ...prev, is_read: true } : prev,
          )
          await reloadCurrentPage()
        } catch (readError) {
          if (!mountedRef.current) return
          setPageError(resolveErrorMessage(readError, t('markReadFailed')))
        }
      }
    } catch (error) {
      if (seq !== detailSeqRef.current || !mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('detailLoadFailed')))
    }
  }

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.is_read) return
    try {
      await markNotificationRead(item.id)
      if (!mountedRef.current) return
      await reloadCurrentPage()
    } catch (error) {
      if (!mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('markReadFailed')))
    }
  }

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || markingAll) return
    setMarkingAll(true)
    try {
      await markAllNotificationsRead()
      if (!mountedRef.current) return
      toast.success(t('markAllReadSuccess'))
      await reloadCurrentPage()
    } catch (error) {
      if (!mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('markAllReadFailed')))
    } finally {
      if (mountedRef.current) setMarkingAll(false)
    }
  }

  const handleEdit = async (item: NotificationItem) => {
    if (!canManage(item)) return
    const seq = ++editSeqRef.current
    try {
      const detail = await getNotification(item.id)
      if (seq !== editSeqRef.current || !mountedRef.current) return
      setEditingNotification(detail)
      setFormOpen(true)
    } catch (error) {
      if (seq !== editSeqRef.current || !mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('detailLoadFailed')))
    }
  }

  const handleDelete = async (item: NotificationItem) => {
    if (!canManage(item)) return
    const ok = await confirmDialog({
      title: t('deleteConfirmTitle'),
      message: t('deleteConfirmMessage', { title: item.title }),
      confirmText: tc('confirm'),
      cancelText: tc('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await deleteNotification(item.id)
      if (!mountedRef.current) return
      toast.success(tc('deleteSuccess'))
      await reloadCurrentPage()
    } catch (error) {
      if (!mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('deleteFailed')))
    }
  }

  const visibleItems = filterNotifications(items, {
    scope: scopeFilter,
    read: readFilter,
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageDescription')}
        actions={
          <>
            <Badge data-testid="unread-count-badge" variant="secondary">
              {t('unreadCountBadge', { count: unreadCount })}
            </Badge>
            <Button
              type="button"
              variant="outline"
              disabled={unreadCount === 0 || markingAll}
              onClick={() => void handleMarkAllRead()}
            >
              {t('markAllReadButton')}
            </Button>
            {isStaff ? (
              <Button
                type="button"
                onClick={() => {
                  if (!isStaff) return
                  setEditingNotification(null)
                  setFormOpen(true)
                }}
              >
                {t('publishButton')}
              </Button>
            ) : null}
          </>
        }
      />

      {pageError ? (
        <Alert variant="error" data-testid="notification-page-error">
          {pageError}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-border bg-card p-4">
        <FormField label={t('scopeFilterLabel')} className="w-48">
          <Select
            value={scopeFilter}
            onChange={(event) => setScopeFilter(event.target.value as ScopeFilter)}
          >
            <option value="all">{t('scopeAll')}</option>
            <option value="school">{t('scopeSchool')}</option>
            <option value="class">{t('scopeClass')}</option>
          </Select>
        </FormField>
        <FormField label={t('readFilterLabel')} className="w-48">
          <Select
            value={readFilter}
            onChange={(event) => setReadFilter(event.target.value as ReadFilter)}
          >
            <option value="all">{t('readAll')}</option>
            <option value="unread">{t('readUnread')}</option>
            <option value="read">{t('readRead')}</option>
          </Select>
        </FormField>
        <p className="text-xs text-muted-foreground">{t('currentPageFilterHint')}</p>
      </div>

      <div className="space-y-4">
        <Table>
          <THead>
            <TR>
              <TH>{t('titleColumn')}</TH>
              <TH>{t('scopeColumn')}</TH>
              <TH>{t('priorityColumn')}</TH>
              <TH>{t('creatorColumn')}</TH>
              <TH>{t('createdAtColumn')}</TH>
              <TH>{tc('status')}</TH>
              <TH>{tc('actions')}</TH>
            </TR>
          </THead>
          <TBody>
            {visibleItems.map((n) => {
              const pMeta = getPriorityMeta(n.priority)
              return (
                <TR
                  key={n.id}
                  data-pinned={n.is_pinned ? 'true' : 'false'}
                  data-read={n.is_read ? 'true' : 'false'}
                  onClick={() => void handleView(n)}
                  className="cursor-pointer"
                >
                  <TD>
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.is_read ? (
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full bg-primary"
                          aria-label={t('unreadStatus')}
                        />
                      ) : null}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          void handleView(n)
                        }}
                        className={
                          n.is_read
                            ? 'text-left font-normal text-foreground'
                            : 'text-left font-semibold text-foreground'
                        }
                      >
                        {n.title}
                      </button>
                      {n.is_pinned ? (
                        <Badge variant="default">{t('pinnedBadge')}</Badge>
                      ) : null}
                    </div>
                  </TD>
                  <TD>
                    <Badge
                      variant={
                        n.class_id === null || n.class_id === undefined
                          ? 'secondary'
                          : 'outline'
                      }
                    >
                      {scopeText(n)}
                    </Badge>
                  </TD>
                  <TD>
                    <Badge variant={pMeta.variant}>{t(pMeta.labelKey)}</Badge>
                  </TD>
                  <TD>{n.creator_name ?? '—'}</TD>
                  <TD>{formatDateTime(n.created_at)}</TD>
                  <TD>
                    <span className="text-xs text-muted-foreground">
                      {n.is_read ? t('readStatus') : t('unreadStatus')}
                    </span>
                  </TD>
                  <TD>
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.is_read ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={(event) => {
                            event.stopPropagation()
                            void handleMarkRead(n)
                          }}
                        >
                          {t('markReadButton')}
                        </Button>
                      ) : null}
                      {canManage(n) ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={(event) => {
                              event.stopPropagation()
                              void handleEdit(n)
                            }}
                          >
                            {tc('edit')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={(event) => {
                              event.stopPropagation()
                              void handleDelete(n)
                            }}
                          >
                            {tc('delete')}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </TD>
                </TR>
              )
            })}
          </TBody>
        </Table>
        {visibleItems.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{tc('empty')}</p>
        ) : null}
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      </div>

      <NotificationFormDialog
        open={formOpen}
        notification={editingNotification}
        classes={classes}
        isAdmin={isAdmin}
        ownClassId={ownClassId}
        isStaff={isStaff}
        onOpenChange={setFormOpen}
        onSaved={reloadCurrentPage}
      />

      <Dialog
        open={detailOpen}
        onOpenChange={(open) => {
          setDetailOpen(open)
          if (!open) setDetailItem(null)
        }}
        title={t('detailDialogTitle')}
      >
        {detailItem ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  detailItem.class_id === null || detailItem.class_id === undefined
                    ? 'secondary'
                    : 'outline'
                }
              >
                {scopeText(detailItem)}
              </Badge>
              <Badge variant={getPriorityMeta(detailItem.priority).variant}>
                {t(getPriorityMeta(detailItem.priority).labelKey)}
              </Badge>
              {detailItem.is_pinned ? (
                <Badge variant="default">{t('pinnedBadge')}</Badge>
              ) : null}
            </div>
            <p className="text-base font-semibold text-foreground">{detailItem.title}</p>
            <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">{t('creatorColumn')}</p>
                <p className="mt-1 text-foreground">{detailItem.creator_name ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('createdAtColumn')}</p>
                <p className="mt-1 text-foreground">
                  {detailItem.created_at ? formatDateTime(detailItem.created_at) : '—'}
                </p>
              </div>
            </div>
            <div className="whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground">
              {detailItem.content ?? ''}
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  )
}
