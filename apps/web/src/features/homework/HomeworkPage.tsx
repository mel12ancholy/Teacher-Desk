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
  RadioGroup,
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
  archiveHomework,
  deleteHomework,
  getHomework,
  listClasses,
  listHomeworks,
  listSubjects,
} from './api'
import { resolveErrorMessage } from './errorDetail'
import {
  computeRemainingTime,
  getDueStatusMeta,
  getRemainingTimeMessage,
  isStaffUser,
} from './homeworkLogic'
import type {
  ClassItem,
  HomeworkItem,
  SubjectItem,
} from './types'
import HomeworkFormDialog from './components/HomeworkFormDialog'

type ArchiveFilter = 'unarchived' | 'archived' | 'all'

const PAGE_SIZE = 20

function archivedParamFromFilter(filter: ArchiveFilter): boolean | null {
  if (filter === 'unarchived') return false
  if (filter === 'archived') return true
  return null
}

export default function HomeworkPage() {
  const { t } = useTranslation('homework')
  const { t: tc } = useTranslation('common')

  const isAdmin = useAuthStore((s) => s.isAdmin)
  const isClassTeacher = useAuthStore((s) => s.isClassTeacher)
  const isTeacher = useAuthStore((s) => s.isTeacher)
  const isStaff = isStaffUser({ isAdmin, isClassTeacher, isTeacher })

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [subjects, setSubjects] = useState<SubjectItem[]>([])
  const [items, setItems] = useState<HomeworkItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)

  const [classId, setClassId] = useState<number | null>(null)
  const [subjectId, setSubjectId] = useState<number | null>(null)
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>('unarchived')
  const archivedParam = archivedParamFromFilter(archiveFilter)

  const [pageError, setPageError] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingHomework, setEditingHomework] = useState<HomeworkItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailItem, setDetailItem] = useState<HomeworkItem | null>(null)

  const listSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const pageRef = useRef(page)
  const classIdRef = useRef(classId)
  const subjectIdRef = useRef(subjectId)
  const archiveFilterRef = useRef(archiveFilter)
  pageRef.current = page
  classIdRef.current = classId
  subjectIdRef.current = subjectId
  archiveFilterRef.current = archiveFilter

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const queryList = useCallback(
    async (
      targetPage: number,
      clsId: number | null,
      subId: number | null,
      arch: boolean | null,
    ): Promise<{ total: number; data: HomeworkItem[] } | null> => {
      const seq = ++listSeqRef.current
      try {
        const res = await listHomeworks({
          page: targetPage,
          page_size: PAGE_SIZE,
          archived: arch,
          class_id: clsId,
          subject_id: subId,
        })
        const data = Array.isArray(res?.data) ? res.data : []
        const nextTotal = typeof res?.total === 'number' ? res.total : 0
        if (seq !== listSeqRef.current || !mountedRef.current) return null
        setItems(data)
        setTotal(nextTotal)
        setPageError(null)
        return { total: nextTotal, data }
      } catch (error) {
        if (seq !== listSeqRef.current || !mountedRef.current) return null
        setItems([])
        setTotal(0)
        setPageError(resolveErrorMessage(error, t('listLoadFailed')))
        return null
      }
    },
    [t],
  )

  // Reference data and initial list load; sequence guard prevents stale list overwrites.
  useEffect(() => {
    let cancelled = false
    Promise.allSettled([listClasses(), listSubjects()]).then(([clsRes, subRes]) => {
      if (cancelled) return
      if (clsRes.status === 'fulfilled') {
        setClasses(Array.isArray(clsRes.value) ? clsRes.value : [])
      }
      if (subRes.status === 'fulfilled') {
        setSubjects(Array.isArray(subRes.value) ? subRes.value : [])
      }
    })
    void queryList(1, null, null, false)
    return () => {
      cancelled = true
    }
  }, [queryList])

  const filterMountedRef = useRef(false)
  useEffect(() => {
    if (!filterMountedRef.current) {
      filterMountedRef.current = true
      return
    }
    void queryList(page, classId, subjectId, archivedParam)
  }, [page, classId, subjectId, archivedParam, queryList])

  const reloadCurrentPage = async () => {
    const targetPage = pageRef.current
    const clsId = classIdRef.current
    const subId = subjectIdRef.current
    const filter = archiveFilterRef.current
    const res = await queryList(targetPage, clsId, subId, archivedParamFromFilter(filter))
    if (
      !res ||
      !mountedRef.current ||
      pageRef.current !== targetPage ||
      classIdRef.current !== clsId ||
      subjectIdRef.current !== subId ||
      archiveFilterRef.current !== filter
    ) {
      return
    }
    // Converge out-of-range page after total shrinks; [page, ...] effect fetches maxPage once.
    const maxPage = Math.max(1, Math.ceil(res.total / PAGE_SIZE))
    if (targetPage > maxPage) {
      setPage(maxPage)
    } else if (targetPage > 1 && res.data.length === 0 && res.total > 0) {
      setPage(Math.max(1, targetPage - 1))
    }
  }

  const handleResetFilters = () => {
    setClassId(null)
    setSubjectId(null)
    setArchiveFilter('unarchived')
    setPage(1)
  }

  const handleView = async (item: HomeworkItem) => {
    try {
      const detail = await getHomework(item.id)
      if (!mountedRef.current) return
      setDetailItem(detail)
      setDetailOpen(true)
    } catch (error) {
      if (!mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('detailLoadFailed')))
    }
  }

  const handleToggleArchive = async (item: HomeworkItem) => {
    if (!isStaff) return
    const wasArchived = item.is_archived
    const ok = wasArchived
      ? await confirmDialog({
          title: t('unarchiveConfirmTitle'),
          message: t('unarchiveConfirmMessage', { title: item.title }),
          confirmText: t('unarchiveConfirmAction'),
          cancelText: tc('cancel'),
        })
      : await confirmDialog({
          title: t('archiveConfirmTitle'),
          message: t('archiveConfirmMessage', { title: item.title }),
          confirmText: tc('confirm'),
          cancelText: tc('cancel'),
        })
    if (!ok) return
    try {
      await archiveHomework(item.id, !wasArchived)
      if (!mountedRef.current) return
      toast.success(wasArchived ? t('unarchiveSuccess') : t('archiveSuccess'))
      await reloadCurrentPage()
    } catch (error) {
      if (!mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('archiveFailed')))
    }
  }

  const handleDelete = async (item: HomeworkItem) => {
    if (!isStaff) return
    const ok = await confirmDialog({
      title: t('deleteConfirmTitle'),
      message: t('deleteConfirmMessage', { title: item.title }),
      confirmText: tc('confirm'),
      cancelText: tc('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await deleteHomework(item.id)
      if (!mountedRef.current) return
      toast.success(t('deleteSuccess'))
      await reloadCurrentPage()
    } catch (error) {
      if (!mountedRef.current) return
      setPageError(resolveErrorMessage(error, t('deleteFailed')))
    }
  }

  // Exact render-time clock without minute rollback; computeRemainingTime floors hours.
  const remainingReferenceNow = new Date(Date.now())

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageDescription')}
        actions={
          isStaff ? (
            <Button
              type="button"
              onClick={() => {
                if (!isStaff) return
                setEditingHomework(null)
                setFormOpen(true)
              }}
            >
              {t('createButton')}
            </Button>
          ) : undefined
        }
      />

      {pageError ? (
        <Alert variant="error" data-testid="homework-page-error">
          {pageError}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-border bg-card p-4">
        <FormField label={t('classFilterLabel')} className="w-48">
          <Select
            value={classId ?? ''}
            onChange={(event) => {
              setClassId(event.target.value === '' ? null : Number(event.target.value))
              setPage(1)
            }}
          >
            <option value="">{t('allClasses')}</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField label={t('subjectFilterLabel')} className="w-48">
          <Select
            value={subjectId ?? ''}
            onChange={(event) => {
              setSubjectId(event.target.value === '' ? null : Number(event.target.value))
              setPage(1)
            }}
          >
            <option value="">{t('allSubjects')}</option>
            {subjects.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {sub.name}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="space-y-1.5">
          <p className="text-sm font-medium text-foreground">{t('archiveFilterLabel')}</p>
          <RadioGroup
            aria-label={t('archiveFilterLabel')}
            value={archiveFilter}
            onValueChange={(value) => {
              setArchiveFilter(value as ArchiveFilter)
              setPage(1)
            }}
            options={[
              { value: 'unarchived', label: t('unarchivedOption') },
              { value: 'archived', label: t('archivedOption') },
              { value: 'all', label: t('allArchiveOption') },
            ]}
          />
        </div>

        <Button type="button" variant="outline" onClick={handleResetFilters}>
          {tc('reset')}
        </Button>
      </div>

      <div className="space-y-4">
        <Table>
          <THead>
            <TR>
              <TH>{t('titleColumn')}</TH>
              <TH>{t('classColumn')}</TH>
              <TH>{t('subjectColumn')}</TH>
              <TH>{t('dueDateColumn')}</TH>
              <TH>{t('dueStatusColumn')}</TH>
              <TH>{t('remainingColumn')}</TH>
              <TH>{t('creatorColumn')}</TH>
              <TH>{t('createdAtColumn')}</TH>
              <TH>{tc('actions')}</TH>
            </TR>
          </THead>
          <TBody>
            {items.map((item) => {
              const meta = getDueStatusMeta(item.due_status)
              const remainingMsg = getRemainingTimeMessage(
                computeRemainingTime(
                  { is_archived: item.is_archived, due_date: item.due_date },
                  remainingReferenceNow,
                ),
              )
              const remainingText = remainingMsg
                ? remainingMsg.vars
                  ? t(remainingMsg.key, remainingMsg.vars)
                  : t(remainingMsg.key)
                : item.due_date
                  ? '—'
                  : t('noDueDate')
              return (
                <TR key={item.id}>
                  <TD className="font-medium">{item.title}</TD>
                  <TD>
                    {item.class_name ??
                      classes.find((c) => c.id === item.class_id)?.name ??
                      '—'}
                  </TD>
                  <TD>
                    {item.subject_name ??
                      subjects.find((s) => s.id === item.subject_id)?.name ??
                      '—'}
                  </TD>
                  <TD>{item.due_date ? formatDateTime(item.due_date) : '—'}</TD>
                  <TD>
                    <Badge variant={meta.variant}>
                      {meta.labelKey ? t(meta.labelKey) : '—'}
                    </Badge>
                  </TD>
                  <TD>{remainingText}</TD>
                  <TD>{item.creator_name ?? '—'}</TD>
                  <TD>{item.created_at ? formatDateTime(item.created_at) : '—'}</TD>
                  <TD>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleView(item)}
                      >
                        {tc('view')}
                      </Button>
                      {isStaff ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              if (!isStaff) return
                              setEditingHomework(item)
                              setFormOpen(true)
                            }}
                          >
                            {tc('edit')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleToggleArchive(item)}
                          >
                            {item.is_archived ? t('unarchiveButton') : t('archiveButton')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => void handleDelete(item)}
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
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('emptyHomework')}</p>
        ) : null}
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      </div>

      <HomeworkFormDialog
        open={formOpen}
        homework={editingHomework}
        classes={classes}
        subjects={subjects}
        isStaff={isStaff}
        defaultClassId={classId}
        onOpenChange={setFormOpen}
        onSaved={reloadCurrentPage}
      />

      <Dialog open={detailOpen} onOpenChange={setDetailOpen} title={t('detailDialogTitle')}>
        {detailItem ? (
          <div className="space-y-4">
            <div>
              <p className="text-xs text-muted-foreground">{t('titleLabel')}</p>
              <p className="mt-1 font-medium text-foreground">{detailItem.title}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">{t('classLabel')}</p>
                <p className="mt-1 text-sm text-foreground">
                  {detailItem.class_name ??
                    classes.find((c) => c.id === detailItem.class_id)?.name ??
                    '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('subjectLabel')}</p>
                <p className="mt-1 text-sm text-foreground">
                  {detailItem.subject_name ??
                    subjects.find((s) => s.id === detailItem.subject_id)?.name ??
                    '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('dueDateLabel')}</p>
                <p className="mt-1 text-sm text-foreground">
                  {detailItem.due_date ? formatDateTime(detailItem.due_date) : t('noDueDate')}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('creatorColumn')}</p>
                <p className="mt-1 text-sm text-foreground">{detailItem.creator_name ?? '—'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('createdAtColumn')}</p>
                <p className="mt-1 text-sm text-foreground">
                  {detailItem.created_at ? formatDateTime(detailItem.created_at) : '—'}
                </p>
              </div>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('contentLabel')}</p>
              <div className="mt-1 whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground">
                {detailItem.content ?? ''}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  )
}
