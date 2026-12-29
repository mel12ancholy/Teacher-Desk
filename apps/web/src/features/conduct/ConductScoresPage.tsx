import { useEffect, useState } from 'react'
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
  cn,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import { getConductSummary, listClasses, listSemesters } from './api'
import {
  buildConductDetailsUrl,
  normalizeOwnClassId,
  readInitialScoreQuery,
  scoreTone,
} from './conductLogic'
import { resolveErrorMessage } from './errorDetail'
import type {
  ClassItem,
  ConductOrder,
  ConductSortBy,
  ConductSummaryItem,
  SemesterItem,
} from './types'

export default function ConductScoresPage() {
  const { t } = useTranslation('conduct')
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const ownClassId = useAuthStore((s) => s.classId)

  const [initialQuery] = useState(() => readInitialScoreQuery(searchParams))
  const [classes, setClasses] = useState<ClassItem[]>([])
  const [semesters, setSemesters] = useState<SemesterItem[]>([])
  const [classId, setClassId] = useState<number | null>(null)
  const [termId, setTermId] = useState<number | null>(null)
  const [sortBy, setSortBy] = useState<ConductSortBy>(initialQuery.sort_by)
  const [order, setOrder] = useState<ConductOrder>(initialQuery.order)

  const [initLoading, setInitLoading] = useState(true)
  const [filtersReady, setFiltersReady] = useState(false)
  const [summary, setSummary] = useState<ConductSummaryItem[]>([])
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function init() {
      setInitLoading(true)
      setErrorMessage(null)
      try {
        const [clsList, termList] = await Promise.all([listClasses(), listSemesters()])
        if (cancelled) return
        const safeClasses = Array.isArray(clsList) ? clsList : []
        const safeTerms = Array.isArray(termList) ? termList : []
        setClasses(safeClasses)
        setSemesters(safeTerms)

        const nextClassId = resolveInitialClassId(
          initialQuery.class_id,
          ownClassId,
          safeClasses,
        )
        const nextTermId =
          initialQuery.term_id !== null &&
          safeTerms.some((s) => s.id === initialQuery.term_id)
            ? initialQuery.term_id
            : (safeTerms[0]?.id ?? null)
        setClassId(nextClassId)
        setTermId(nextTermId)
        setFiltersReady(true)
      } catch (error) {
        if (cancelled) return
        setClasses([])
        setSemesters([])
        setClassId(null)
        setTermId(null)
        setErrorMessage(resolveErrorMessage(error, t('summaryLoadFailed')))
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

  useEffect(() => {
    if (!filtersReady) return
    if (classId === null || termId === null) {
      setSummary([])
      return
    }
    let cancelled = false
    async function loadSummary() {
      setSummaryLoading(true)
      setErrorMessage(null)
      try {
        const rows = await getConductSummary({
          term_id: termId as number,
          class_id: classId as number,
          sort_by: sortBy,
          order,
        })
        if (!cancelled) setSummary(Array.isArray(rows) ? rows : [])
      } catch (error) {
        if (!cancelled) {
          setSummary([])
          setErrorMessage(resolveErrorMessage(error, t('summaryLoadFailed')))
        }
      } finally {
        if (!cancelled) setSummaryLoading(false)
      }
    }
    void loadSummary()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersReady, classId, termId, sortBy, order])

  const syncUrl = (next: {
    class_id: number | null
    term_id: number | null
    sort_by: ConductSortBy
    order: ConductOrder
  }) => {
    const params = new URLSearchParams()
    if (next.class_id !== null) params.set('class_id', String(next.class_id))
    if (next.term_id !== null) params.set('term_id', String(next.term_id))
    params.set('sort_by', next.sort_by)
    params.set('order', next.order)
    setSearchParams(params, { replace: true })
  }

  const openDetails = (studentId?: number) => {
    navigate(
      buildConductDetailsUrl({
        class_id: classId,
        term_id: termId,
        student_id: studentId ?? null,
      }),
    )
  }

  const noClasses = filtersReady && classes.length === 0
  const noTerms = filtersReady && !noClasses && (semesters.length === 0 || termId === null)
  const hideSummaryCard =
    !initLoading &&
    !summaryLoading &&
    summary.length === 0 &&
    (noClasses || noTerms || errorMessage !== null)

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('scoresPageTitle')}
        description={t('scoresPageDescription')}
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => openDetails()}
          >
            {t('viewAllDetailsButton')}
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">{t('classLabel')}</span>
            <Select
              aria-label={t('classLabel')}
              className="w-40"
              value={classId ?? ''}
              disabled={initLoading || !filtersReady}
              onChange={(event) => {
                const raw = event.target.value
                const next = raw === '' ? null : Number(raw)
                setClassId(next)
                syncUrl({ class_id: next, term_id: termId, sort_by: sortBy, order })
              }}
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
                setTermId(next)
                syncUrl({ class_id: classId, term_id: next, sort_by: sortBy, order })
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
            <span className="text-sm text-muted-foreground">{t('sortByLabel')}</span>
            <Select
              aria-label={t('sortByLabel')}
              className="w-36"
              value={sortBy}
              disabled={initLoading || !filtersReady}
              onChange={(event) => {
                const next: ConductSortBy = event.target.value === 'score' ? 'score' : 'name'
                setSortBy(next)
                syncUrl({ class_id: classId, term_id: termId, sort_by: next, order })
              }}
            >
              <option value="name">{t('sortByName')}</option>
              <option value="score">{t('sortByScore')}</option>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">{t('sortOrderLabel')}</span>
            <Select
              aria-label={t('sortOrderLabel')}
              className="w-28"
              value={order}
              disabled={initLoading || !filtersReady}
              onChange={(event) => {
                const next: ConductOrder = event.target.value === 'desc' ? 'desc' : 'asc'
                setOrder(next)
                syncUrl({ class_id: classId, term_id: termId, sort_by: sortBy, order: next })
              }}
            >
              <option value="asc">{t('orderAsc')}</option>
              <option value="desc">{t('orderDesc')}</option>
            </Select>
          </div>
        </div>
      </Card>

      {errorMessage ? (
        <Alert variant="error" title={t('errorTitle')}>
          {errorMessage}
        </Alert>
      ) : null}
      {noClasses ? <Alert variant="warning">{t('noClassesAvailable')}</Alert> : null}
      {noTerms ? <Alert variant="info">{t('selectTermFirst')}</Alert> : null}

      {!hideSummaryCard ? (
        <Card>
          {initLoading || summaryLoading ? (
            <LoadingState />
          ) : !noClasses && !noTerms && !errorMessage && summary.length === 0 ? (
            <Empty description={t('summaryEmpty')} />
          ) : summary.length > 0 ? (
            <Table>
              <THead>
                <TR>
                  <TH>{t('studentNameColumn')}</TH>
                  <TH>{t('conductScoreColumn')}</TH>
                  <TH className="text-right">{t('actionsColumn')}</TH>
                </TR>
              </THead>
              <TBody>
                {summary.map((row) => (
                  <TR
                    key={`${row.student_id}-${row.term_id}`}
                    className="cursor-pointer"
                    onClick={() => openDetails(row.student_id)}
                  >
                    <TD className="font-medium">{row.student_name}</TD>
                    <TD
                      className={cn(
                        'font-semibold',
                        scoreTone(row.total_score) === 'positive' && 'text-teal-700',
                        scoreTone(row.total_score) === 'negative' && 'text-destructive',
                      )}
                    >
                      {row.total_score}
                    </TD>
                    <TD className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="link"
                        onClick={(event) => {
                          event.stopPropagation()
                          openDetails(row.student_id)
                        }}
                      >
                        {t('viewDetailButton')}
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : null}
        </Card>
      ) : null}
    </div>
  )
}

function resolveInitialClassId(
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
