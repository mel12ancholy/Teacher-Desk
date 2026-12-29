import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Card,
  Empty,
  LoadingState,
  PageHeader,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  toast,
  cn,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import {
  deleteConductDetail,
  getConductDetails,
  getConductSummary,
  listClasses,
  listSemesters,
  listStudents,
} from './api'
import {
  buildConductScoresUrl,
  formatScore,
  normalizeOwnClassId,
  readInitialDetailQuery,
  scoreTone,
} from './conductLogic'
import { resolveErrorMessage } from './errorDetail'
import type {
  ClassItem,
  ConductDetail,
  ConductOrder,
  ConductSummaryItem,
  SemesterItem,
  StudentItem,
} from './types'
import ConductDetailFormDialog from './components/ConductDetailFormDialog'

export default function ConductDetailsPage() {
  const { t } = useTranslation('conduct')
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const ownClassId = useAuthStore((s) => s.classId)

  const [initialQuery] = useState(() => readInitialDetailQuery(searchParams))
  const [classes, setClasses] = useState<ClassItem[]>([])
  const [semesters, setSemesters] = useState<SemesterItem[]>([])
  const [students, setStudents] = useState<StudentItem[]>([])
  const [classId, setClassId] = useState<number | null>(initialQuery.class_id)
  const [termId, setTermId] = useState<number | null>(initialQuery.term_id)
  const [studentId, setStudentId] = useState<number | null>(initialQuery.student_id)
  const [order, setOrder] = useState<ConductOrder>(initialQuery.order)

  const [filtersReady, setFiltersReady] = useState(false)
  const [initLoading, setInitLoading] = useState(true)
  const [details, setDetails] = useState<ConductDetail[]>([])
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [summaryRows, setSummaryRows] = useState<ConductSummaryItem[]>([])
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [lastDetailNotice, setLastDetailNotice] = useState<string | null>(null)
  const [studentsErrorMessage, setStudentsErrorMessage] = useState<string | null>(null)
  const [classChangeLoading, setClassChangeLoading] = useState(false)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [dialogMode, setDialogMode] = useState<'create' | 'edit'>('create')
  const [editingDetail, setEditingDetail] = useState<ConductDetail | null>(null)
  const [dialogDefaultStudentId, setDialogDefaultStudentId] = useState<number | null>(null)

  const classChangeSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const classIdRef = useRef<number | null>(classId)
  const termIdRef = useRef<number | null>(termId)
  const studentIdRef = useRef<number | null>(studentId)
  const orderRef = useRef<ConductOrder>(order)
  classIdRef.current = classId
  termIdRef.current = termId
  studentIdRef.current = studentId
  orderRef.current = order

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      classChangeSeqRef.current += 1
    }
  }, [])

  const syncUrl = (next: {
    class_id: number | null
    term_id: number | null
    student_id: number | null
    order: ConductOrder
  }) => {
    const params = new URLSearchParams()
    if (next.class_id !== null) params.set('class_id', String(next.class_id))
    if (next.term_id !== null) params.set('term_id', String(next.term_id))
    if (next.student_id !== null) params.set('student_id', String(next.student_id))
    params.set('order', next.order)
    setSearchParams(params, { replace: true })
  }

  // Initial reference data load + student_id validation before first details request.
  useEffect(() => {
    let cancelled = false
    async function init() {
      setInitLoading(true)
      setErrorMessage(null)
      setStudentsErrorMessage(null)
      try {
        const [clsList, termList] = await Promise.all([listClasses(), listSemesters()])
        if (cancelled) return
        const safeClasses = Array.isArray(clsList) ? clsList : []
        const safeTerms = Array.isArray(termList) ? termList : []
        setClasses(safeClasses)
        setSemesters(safeTerms)

        const nextClassId = resolveDetailClassId(
          initialQuery.class_id,
          ownClassId,
          safeClasses,
        )
        const nextTermId =
          initialQuery.term_id !== null &&
          safeTerms.some((s) => s.id === initialQuery.term_id)
            ? initialQuery.term_id
            : (safeTerms[0]?.id ?? null)

        let nextStudents: StudentItem[] = []
        let studentsLoadedOk = false
        try {
          const stuRes = await listStudents(
            nextClassId !== null
              ? { class_id: nextClassId, page_size: 1000 }
              : { page_size: 1000 },
          )
          if (cancelled) return
          nextStudents = Array.isArray(stuRes?.data) ? stuRes.data : []
          studentsLoadedOk = true
        } catch (stuError) {
          if (cancelled) return
          setStudentsErrorMessage(resolveErrorMessage(stuError, t('detailsLoadFailed')))
        }

        let nextStudentId = initialQuery.student_id
        if (
          nextStudentId !== null &&
          studentsLoadedOk &&
          !nextStudents.some((s) => s.id === nextStudentId)
        ) {
          nextStudentId = null
        }

        setClassId(nextClassId)
        setTermId(nextTermId)
        setStudents(nextStudents)
        setStudentId(nextStudentId)
        setFiltersReady(true)
        syncUrl({
          class_id: nextClassId,
          term_id: nextTermId,
          student_id: nextStudentId,
          order: orderRef.current,
        })
      } catch (error) {
        if (cancelled) return
        setClasses([])
        setSemesters([])
        setClassId(null)
        setTermId(null)
        setErrorMessage(resolveErrorMessage(error, t('detailsLoadFailed')))
        setFiltersReady(true)
      } finally {
        if (!cancelled) setInitLoading(false)
      }
    }
    void init()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Details list fetch.
  useEffect(() => {
    if (!filtersReady) return
    if (termId === null) {
      setDetails([])
      return
    }
    let cancelled = false
    async function loadDetails() {
      setDetailsLoading(true)
      setErrorMessage(null)
      try {
        const rows = await getConductDetails({
          term_id: termId as number,
          class_id: classId,
          student_id: studentId,
          order,
        })
        if (!cancelled) setDetails(Array.isArray(rows) ? rows : [])
      } catch (error) {
        if (!cancelled) {
          setDetails([])
          setErrorMessage(resolveErrorMessage(error, t('detailsLoadFailed')))
        }
      } finally {
        if (!cancelled) setDetailsLoading(false)
      }
    }
    void loadDetails()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersReady, classId, termId, studentId, order, refreshTick])

  // Summary fetch from backend (never computed by summing details on client).
  useEffect(() => {
    if (!filtersReady || termId === null) {
      setSummaryRows([])
      return
    }
    let cancelled = false
    async function loadSummary() {
      try {
        const rows = await getConductSummary({
          term_id: termId as number,
          class_id: classId,
          sort_by: 'name',
          order: 'asc',
        })
        if (!cancelled) setSummaryRows(Array.isArray(rows) ? rows : [])
      } catch {
        if (!cancelled) setSummaryRows([])
      }
    }
    void loadSummary()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersReady, classId, termId, refreshTick])

  const studentTotalScore = useMemo(() => {
    if (studentId === null) return null
    const found = summaryRows.find((r) => r.student_id === studentId)
    return found ? found.total_score : null
  }, [studentId, summaryRows])

  const handleClassChange = async (rawValue: string) => {
    const seq = ++classChangeSeqRef.current
    const nextClassId = rawValue === '' ? null : Number(rawValue)
    setLastDetailNotice(null)
    setStudentsErrorMessage(null)
    setClassChangeLoading(true)
    try {
      const res = await listStudents(
        nextClassId !== null
          ? { class_id: nextClassId, page_size: 1000 }
          : { page_size: 1000 },
      )
      if (seq !== classChangeSeqRef.current || !mountedRef.current) return
      const nextStudents = Array.isArray(res?.data) ? res.data : []
      const currentStudentId = studentIdRef.current
      const nextStudentId =
        currentStudentId !== null && nextStudents.some((s) => s.id === currentStudentId)
          ? currentStudentId
          : null
      classIdRef.current = nextClassId
      studentIdRef.current = nextStudentId
      setClassId(nextClassId)
      setStudents(nextStudents)
      setStudentId(nextStudentId)
      setStudentsErrorMessage(null)
      setClassChangeLoading(false)
      syncUrl({
        class_id: nextClassId,
        term_id: termIdRef.current,
        student_id: nextStudentId,
        order: orderRef.current,
      })
    } catch (error) {
      if (seq !== classChangeSeqRef.current || !mountedRef.current) return
      setClassChangeLoading(false)
      setStudentsErrorMessage(resolveErrorMessage(error, t('detailsLoadFailed')))
    }
  }

  const handleStudentFilterChange = (rawValue: string) => {
    const nextStudentId = rawValue === '' ? null : Number(rawValue)
    studentIdRef.current = nextStudentId
    setStudentId(nextStudentId)
    setLastDetailNotice(null)
    syncUrl({ class_id: classId, term_id: termId, student_id: nextStudentId, order })
  }

  const openCreateDialog = () => {
    if (initLoading || !filtersReady || classChangeLoading) return
    setDialogDefaultStudentId(studentId)
    setDialogMode('create')
    setEditingDetail(null)
    setDialogOpen(true)
  }

  const openEditDialog = (detail: ConductDetail) => {
    setDialogDefaultStudentId(detail.student_id)
    setDialogMode('edit')
    setEditingDetail(detail)
    setDialogOpen(true)
  }

  const handleSaved = (mode: 'create' | 'edit', savedStudentId?: number) => {
    setDialogOpen(false)
    setLastDetailNotice(null)
    toast.success(t(mode === 'create' ? 'createSuccess' : 'updateSuccess'))
    if (mode === 'create' && savedStudentId != null && savedStudentId !== studentIdRef.current) {
      studentIdRef.current = savedStudentId
      setStudentId(savedStudentId)
      syncUrl({
        class_id: classIdRef.current,
        term_id: termIdRef.current,
        student_id: savedStudentId,
        order: orderRef.current,
      })
    }
    setRefreshTick((n) => n + 1)
  }

  const handleDelete = async (row: ConductDetail) => {
    const studentDetailCount = details.filter((d) => d.student_id === row.student_id).length
    const isLastDetail = studentDetailCount <= 1
    const confirmed = await confirmDialog({
      title: t('deleteConfirmTitle'),
      message: isLastDetail ? t('deleteLastConfirmMessage') : t('deleteConfirmMessage'),
      confirmText: t('deleteConfirmButton'),
      cancelText: t('cancelButton'),
      danger: true,
    })
    if (!confirmed) return

    try {
      await deleteConductDetail(row.id)
      setLastDetailNotice(isLastDetail ? row.student_name : null)
      toast.success(t('deleteSuccess'))
      setRefreshTick((n) => n + 1)
    } catch (error) {
      setErrorMessage(resolveErrorMessage(error, t('deleteFailed')))
    }
  }

  const noClasses = filtersReady && classes.length === 0
  const showTermHint = filtersReady && !noClasses && termId === null
  const showClassHint = filtersReady && !noClasses && !showTermHint && classId === null

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('detailsPageTitle')}
        description={t('detailsPageDescription')}
        actions={
          <Button
            type="button"
            onClick={openCreateDialog}
            disabled={initLoading || !filtersReady || classChangeLoading}
          >
            {t('addRecordButton')}
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('classLabel')}</span>
              <Select
                aria-label={t('classLabel')}
                className="w-40"
                value={classId ?? ''}
                disabled={initLoading || !filtersReady}
                onChange={(event) => void handleClassChange(event.target.value)}
              >
                {classId === null ? (
                  <option value="">{t('selectClassPlaceholder')}</option>
                ) : null}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('termLabel')}</span>
              <Select
                aria-label={t('termLabel')}
                className="w-40"
                value={termId ?? ''}
                disabled={initLoading || !filtersReady}
                onChange={(event) => {
                  const raw = event.target.value
                  const next = raw === '' ? null : Number(raw)
                  termIdRef.current = next
                  setTermId(next)
                  setLastDetailNotice(null)
                  syncUrl({ class_id: classId, term_id: next, student_id: studentId, order })
                }}
              >
                {termId === null ? (
                  <option value="">{t('selectTermPlaceholder')}</option>
                ) : null}
                {semesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('studentLabel')}</span>
              <Select
                aria-label={t('studentLabel')}
                className="w-40"
                value={studentId ?? ''}
                disabled={initLoading || !filtersReady}
                onChange={(event) => handleStudentFilterChange(event.target.value)}
              >
                <option value="">{t('allStudentsPlaceholder')}</option>
                {students.map((stu) => (
                  <option key={stu.id} value={stu.id}>
                    {stu.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('timeOrderLabel')}</span>
              <Select
                aria-label={t('timeOrderLabel')}
                className="w-28"
                value={order}
                disabled={initLoading || !filtersReady}
                onChange={(event) => {
                  const next: ConductOrder = event.target.value === 'asc' ? 'asc' : 'desc'
                  orderRef.current = next
                  setOrder(next)
                  syncUrl({ class_id: classId, term_id: termId, student_id: studentId, order: next })
                }}
              >
                <option value="desc">{t('orderDesc')}</option>
                <option value="asc">{t('orderAsc')}</option>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={initLoading || !filtersReady}
              onClick={() => setRefreshTick((n) => n + 1)}
            >
              {t('queryButton')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {studentId === null ? (
              <span className="text-sm text-muted-foreground">
                {t('allStudentsSummaryTitle', { count: details.length })}
              </span>
            ) : (
              <div className="rounded-md border border-teal-200 bg-teal-50 px-4 py-2 text-sm text-teal-900">
                <span className="mr-2 font-medium">{t('totalScoreLabel')}</span>
                <span
                  data-testid="student-total-score"
                  className={cn(
                    'text-lg font-semibold tabular-nums',
                    studentTotalScore !== null && scoreTone(studentTotalScore) === 'negative' &&
                      'text-destructive',
                  )}
                >
                  {studentTotalScore === null ? '—' : String(studentTotalScore)}
                </span>
              </div>
            )}
            <Button
              type="button"
              variant="link"
              onClick={() =>
                navigate(buildConductScoresUrl({ class_id: classId, term_id: termId }))
              }
            >
              {t('backToSummary')}
            </Button>
          </div>
        </div>
      </Card>

      {errorMessage ? (
        <Alert variant="error" title={t('errorTitle')}>
          {errorMessage}
        </Alert>
      ) : null}
      {studentsErrorMessage ? (
        <Alert variant="error" title={t('errorTitle')}>
          {studentsErrorMessage}
        </Alert>
      ) : null}
      {noClasses ? <Alert variant="warning">{t('noClassesAvailable')}</Alert> : null}
      {showTermHint ? <Alert variant="info">{t('selectTermFirst')}</Alert> : null}
      {showClassHint ? <Alert variant="info">{t('selectClassFirst')}</Alert> : null}
      {lastDetailNotice !== null ? (
        <Alert variant="info">{t('lastDetailDeletedNotice', { name: lastDetailNotice })}</Alert>
      ) : null}

      <Card>
        {initLoading || detailsLoading || classChangeLoading ? (
          <LoadingState />
        ) : details.length === 0 ? (
          <Empty description={t('detailsEmpty')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('studentNameColumn')}</TH>
                <TH>{t('timeColumn')}</TH>
                <TH>{t('scoreColumn')}</TH>
                <TH>{t('remarkColumn')}</TH>
                <TH className="text-right">{t('actionsColumn')}</TH>
              </TR>
            </THead>
            <TBody>
              {details.map((item) => (
                <TR key={item.id}>
                  <TD className="font-medium">{item.student_name}</TD>
                  <TD>{item.record_time.replace('T', ' ').slice(0, 19)}</TD>
                  <TD
                    className={cn(
                      'font-semibold',
                      scoreTone(item.score) === 'positive' && 'text-teal-700',
                      scoreTone(item.score) === 'negative' && 'text-destructive',
                    )}
                  >
                    {formatScore(item.score)}
                  </TD>
                  <TD>{item.remark ?? ''}</TD>
                  <TD className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEditDialog(item)}
                      >
                        {t('editButton')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => void handleDelete(item)}
                      >
                        {t('deleteButton')}
                      </Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <ConductDetailFormDialog
        open={dialogOpen}
        mode={dialogMode}
        detail={editingDetail}
        termId={termId}
        defaultStudentId={dialogDefaultStudentId}
        students={students}
        onOpenChange={setDialogOpen}
        onSaved={handleSaved}
      />
    </div>
  )
}

function resolveDetailClassId(
  urlClassId: number | null,
  ownClassId: number | string | null | undefined,
  classes: readonly ClassItem[],
): number | null {
  if (classes.length === 0) return null
  if (urlClassId !== null && classes.some((c) => c.id === urlClassId)) return urlClassId
  const own = normalizeOwnClassId(ownClassId)
  if (own !== null && classes.some((c) => c.id === own)) return own
  return classes[0].id
}
