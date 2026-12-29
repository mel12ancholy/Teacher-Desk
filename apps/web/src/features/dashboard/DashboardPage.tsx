import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  Alert,
  Badge,
  Card,
  EChart,
  Empty,
  LoadingState,
  PageHeader,
  Select,
  Statistic,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import {
  getClassExams,
  getConductSummary,
  getDashboardStats,
  getExamReport,
  listClasses,
  listRecentHomeworks,
  listSemesters,
} from './api'
import { buildSubjectScoreRateBarOption } from './chartOptions'
import { extractErrorDetail } from './errorDetail'
import {
  buildQuerySearch,
  computeExamProgressCounts,
  conductScoreClass,
  formatDueDateTime,
  formatSignedScore,
  getHomeworkStatusMeta,
  resolveInitialExamClassId,
  topConductRows,
  type HomeworkStatusKind,
} from './logic'
import type {
  ClassExamItem,
  ClassItem,
  ConductSummaryItem,
  DashboardStats,
  ExamReportSummaryData,
  HomeworkItem,
  SemesterItem,
} from './types'

const INITIAL_STATS: DashboardStats = {
  total_students: 0,
  total_classes: 0,
  total_scores: 0,
  attendance_rate: 0,
  recent_scores: [],
}

async function loadExamChain(
  startClassId: number | null,
  semesterName: string,
  classList: ClassItem[],
  allowAutoFallback: boolean,
): Promise<{ classId: number | null; report: ExamReportSummaryData | null }> {
  if (startClassId === null) return { classId: null, report: null }

  const fetchLatestReport = async (cid: number): Promise<ExamReportSummaryData | null> => {
    const exams = await getClassExams({ class_id: cid, semester: semesterName || undefined })
    const list: ClassExamItem[] = Array.isArray(exams) ? exams : []
    if (!list.length) return null
    const latest = list[list.length - 1]
    if (!latest || !latest.key) return null
    const report = await getExamReport({
      class_id: cid,
      semester: semesterName,
      exam_key: latest.key,
    })
    return report && typeof report === 'object' ? report : null
  }

  const firstReport = await fetchLatestReport(startClassId)
  if (firstReport || !allowAutoFallback) {
    return { classId: startClassId, report: firstReport }
  }

  for (const c of classList) {
    if (c.id === startClassId) continue
    const otherReport = await fetchLatestReport(c.id)
    if (otherReport) {
      return { classId: c.id, report: otherReport }
    }
  }

  return { classId: startClassId, report: null }
}

function homeworkStatusLabel(
  kind: HomeworkStatusKind,
  t: (key: string) => string,
): string {
  switch (kind) {
    case 'overdue':
      return t('hwStatusOverdue')
    case 'due_soon':
      return t('hwStatusDueSoon')
    case 'ongoing':
      return t('hwStatusOngoing')
    case 'no_due':
      return t('hwStatusNoDue')
    case 'archived':
      return t('hwStatusArchived')
    default:
      return '—'
  }
}

export default function DashboardPage() {
  const { t } = useTranslation('dashboard')

  const [bootReady, setBootReady] = useState(false)

  const [semesters, setSemesters] = useState<SemesterItem[]>([])
  const [semestersLoaded, setSemestersLoaded] = useState(false)
  const [semestersError, setSemestersError] = useState<string | null>(null)

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [classesLoaded, setClassesLoaded] = useState(false)
  const [classesError, setClassesError] = useState<string | null>(null)

  const [semester, setSemester] = useState('')
  const [examClassId, setExamClassId] = useState<number | null>(null)

  const [stats, setStats] = useState<DashboardStats>(INITIAL_STATS)
  const [statsLoading, setStatsLoading] = useState(false)
  const [statsError, setStatsError] = useState<string | null>(null)

  const [examReport, setExamReport] = useState<ExamReportSummaryData | null>(null)
  const [examLoading, setExamLoading] = useState(false)
  const [examError, setExamError] = useState<string | null>(null)

  const [conductRows, setConductRows] = useState<ConductSummaryItem[]>([])
  const [conductError, setConductError] = useState<string | null>(null)

  const [homeworks, setHomeworks] = useState<HomeworkItem[]>([])
  const [homeworkError, setHomeworkError] = useState<string | null>(null)

  const manualClassSelectRef = useRef(false)
  const skipNextExamFetchRef = useRef<number | null>(null)
  const skipStatsFirstRunRef = useRef(true)
  const skipExamFirstRunRef = useRef(true)
  const skipConductFirstRunRef = useRef(true)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const [semRes, clsRes, hwRes] = await Promise.allSettled([
        listSemesters(),
        listClasses(),
        listRecentHomeworks({ archived: false, page: 1, page_size: 5 }),
      ])
      if (cancelled) return

      const semList = semRes.status === 'fulfilled' && Array.isArray(semRes.value) ? semRes.value : []
      const clsList = clsRes.status === 'fulfilled' && Array.isArray(clsRes.value) ? clsRes.value : []
      const initialSemester = semList[0]?.name ?? ''
      const initialClassId = resolveInitialExamClassId(clsList, useAuthStore.getState().classId)
      const initialTerm = semList[0] ?? null

      const [statsRes, examRes, conductRes] = await Promise.allSettled([
        getDashboardStats({ semester: initialSemester || undefined }),
        loadExamChain(initialClassId, initialSemester, clsList, true),
        initialTerm
          ? getConductSummary({ term_id: initialTerm.id })
          : Promise.resolve([] as ConductSummaryItem[]),
      ])
      if (cancelled) return

      setSemesters(semList)
      setSemestersLoaded(true)
      setSemester(initialSemester)
      setSemestersError(
        semRes.status === 'rejected'
          ? (extractErrorDetail(semRes.reason) ?? t('loadSemestersFailed'))
          : null,
      )

      setClasses(clsList)
      setClassesLoaded(true)
      setClassesError(
        clsRes.status === 'rejected'
          ? (extractErrorDetail(clsRes.reason) ?? t('loadClassesFailed'))
          : null,
      )

      if (hwRes.status === 'fulfilled') {
        setHomeworks(hwRes.value && Array.isArray(hwRes.value.data) ? hwRes.value.data : [])
        setHomeworkError(null)
      } else {
        setHomeworks([])
        setHomeworkError(extractErrorDetail(hwRes.reason) ?? t('loadHomeworkFailed'))
      }

      if (statsRes.status === 'fulfilled' && statsRes.value && typeof statsRes.value === 'object') {
        setStats({
          ...statsRes.value,
          recent_scores: Array.isArray(statsRes.value.recent_scores) ? statsRes.value.recent_scores : [],
        })
        setStatsError(null)
      } else {
        setStats(INITIAL_STATS)
        setStatsError(
          statsRes.status === 'rejected'
            ? (extractErrorDetail(statsRes.reason) ?? t('loadStatsFailed'))
            : t('loadStatsFailed'),
        )
      }

      if (conductRes.status === 'fulfilled') {
        setConductRows(topConductRows(conductRes.value, 6))
        setConductError(null)
      } else {
        setConductRows([])
        setConductError(extractErrorDetail(conductRes.reason) ?? t('loadConductFailed'))
      }

      if (examRes.status === 'fulfilled') {
        setExamClassId(examRes.value.classId)
        setExamReport(examRes.value.report)
        setExamError(null)
      } else {
        setExamClassId(initialClassId)
        setExamReport(null)
        setExamError(extractErrorDetail(examRes.reason) ?? t('loadExamFailed'))
      }
      setExamLoading(false)
      setBootReady(true)
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!bootReady || !semestersLoaded) return
    if (skipStatsFirstRunRef.current) {
      skipStatsFirstRunRef.current = false
      return
    }
    let cancelled = false
    setStatsLoading(true)
    getDashboardStats({ semester: semester || undefined })
      .then((data) => {
        if (cancelled) return
        if (data && typeof data === 'object') {
          setStats({
            ...data,
            recent_scores: Array.isArray(data.recent_scores) ? data.recent_scores : [],
          })
        } else {
          setStats(INITIAL_STATS)
        }
        setStatsError(null)
        setStatsLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setStats(INITIAL_STATS)
        setStatsError(extractErrorDetail(err) ?? t('loadStatsFailed'))
        setStatsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [bootReady, semester, semestersLoaded, t])

  useEffect(() => {
    if (!bootReady || !classesLoaded || !semestersLoaded) return
    if (skipExamFirstRunRef.current) {
      skipExamFirstRunRef.current = false
      return
    }
    if (skipNextExamFetchRef.current !== null && skipNextExamFetchRef.current === examClassId) {
      skipNextExamFetchRef.current = null
      return
    }
    skipNextExamFetchRef.current = null

    const autoFallback = !manualClassSelectRef.current
    manualClassSelectRef.current = false

    if (examClassId === null) {
      setExamReport(null)
      setExamError(null)
      setExamLoading(false)
      return
    }

    let cancelled = false
    setExamLoading(true)
    setExamError(null)

    loadExamChain(examClassId, semester, classes, autoFallback)
      .then((res) => {
        if (cancelled) return
        if (res.classId !== examClassId) {
          skipNextExamFetchRef.current = res.classId
          setExamClassId(res.classId)
        }
        setExamReport(res.report)
        setExamLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setExamReport(null)
        setExamError(extractErrorDetail(err) ?? t('loadExamFailed'))
        setExamLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [bootReady, examClassId, semester, classesLoaded, semestersLoaded, classes, t])

  const currentTerm = useMemo(() => {
    return semesters.find((s) => s.name === semester) || semesters[0] || null
  }, [semesters, semester])

  useEffect(() => {
    if (!bootReady || !semestersLoaded) return
    if (skipConductFirstRunRef.current) {
      skipConductFirstRunRef.current = false
      return
    }
    if (!currentTerm) {
      setConductRows([])
      setConductError(null)
      return
    }
    let cancelled = false
    getConductSummary({ term_id: currentTerm.id })
      .then((rows) => {
        if (cancelled) return
        setConductRows(topConductRows(rows, 6))
        setConductError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setConductRows([])
        setConductError(extractErrorDetail(err) ?? t('loadConductFailed'))
      })
    return () => {
      cancelled = true
    }
  }, [bootReady, currentTerm, semestersLoaded, t])

  const subjectRateOption = useMemo(
    () =>
      buildSubjectScoreRateBarOption(examReport?.subjects ?? [], {
        fullScoreLabel: t('colFullScore'),
        rateLabel: t('colScoreRate'),
        gradeAvgLabel: t('colGradeAvgEntered'),
      }),
    [examReport, t],
  )

  const progressCounts = useMemo(
    () => computeExamProgressCounts(examReport?.rankings),
    [examReport],
  )

  const criticalCount =
    (examReport?.critical?.excellence?.length ?? 0) +
    (examReport?.critical?.pass?.length ?? 0)

  const scoresTo = `/scores${buildQuerySearch({
    class_id: examClassId ?? undefined,
    semester: semester || undefined,
  })}`
  const analysisTo = `/analysis${buildQuerySearch({
    class_id: examClassId ?? undefined,
    semester: semester || undefined,
    exam_type: examReport?.exam?.exam_type ?? undefined,
    exam_date: examReport?.exam?.date ?? undefined,
  })}`
  const conductTo = `/conduct-details${buildQuerySearch({
    term_id: currentTerm?.id,
    class_id: examClassId ?? undefined,
  })}`

  if (!bootReady) {
    return <LoadingState text={t('loadingOverview')} />
  }

  const recentScores = Array.isArray(stats.recent_scores) ? stats.recent_scores : []

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageSubtitle')}
        actions={
          <div className="w-48">
            <Select
              aria-label={t('selectSemesterAria')}
              value={semester}
              onChange={(e) => {
                manualClassSelectRef.current = false
                setSemester(e.target.value)
              }}
            >
              <option value="">{t('allSemesters')}</option>
              {semesters.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      {semestersError ? <Alert variant="error">{semestersError}</Alert> : null}
      {classesError ? <Alert variant="error">{classesError}</Alert> : null}
      {statsError ? <Alert variant="error">{statsError}</Alert> : null}

      <section className="space-y-2" aria-busy={statsLoading}>
        <div
          role="group"
          aria-label={t('overviewGroupLabel')}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Statistic title={t('statTotalStudents')} value={stats.total_students ?? 0} />
          <Statistic title={t('statTotalClasses')} value={stats.total_classes ?? 0} />
          <Statistic title={t('statTotalScores')} value={stats.total_scores ?? 0} />
          <Statistic
            title={t('statAttendanceRate')}
            value={`${stats.attendance_rate ?? 0}%`}
          />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card
            title={t('latestExamTitle')}
            extra={
              <div className="w-44">
                <Select
                  aria-label={t('selectClassAria')}
                  placeholder={t('selectClassPlaceholder')}
                  value={examClassId ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value
                    const num = raw ? Number(raw) : null
                    manualClassSelectRef.current = true
                    setExamClassId(num !== null && Number.isFinite(num) && num > 0 ? num : null)
                  }}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
            }
          >
            {examError ? <Alert variant="error">{examError}</Alert> : null}

            {examReport ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="font-medium">{examReport.exam?.label ?? ''}</div>
                    <div className="text-xs text-muted-foreground">
                      {t('examDateLabel', { date: examReport.exam?.date || '-' })}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {examReport.prev_exam ? (
                      <Badge variant="secondary">
                        {t('comparePrevTag', { label: examReport.prev_exam.label })}
                      </Badge>
                    ) : (
                      <Badge variant="outline">{t('noPrevExamTag')}</Badge>
                    )}
                    <Link
                      to={analysisTo}
                      aria-label={t('viewFullReport')}
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      {t('viewFullReport')}
                    </Link>
                  </div>
                </div>

                <div
                  role="group"
                  aria-label={t('miniMetricGroupLabel')}
                  className="grid grid-cols-2 gap-3 sm:grid-cols-3"
                >
                  <div className="rounded-md bg-muted p-3">
                    <div className="text-xs text-muted-foreground">{t('miniStudentCount')}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">
                      {examReport.summary?.student_count ?? 0}
                    </div>
                  </div>
                  <div className="rounded-md bg-muted p-3">
                    <div className="text-xs text-muted-foreground">{t('miniAvgRate')}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">
                      {`${examReport.summary?.avg ?? 0}%`}
                    </div>
                  </div>
                  <div className="rounded-md bg-muted p-3">
                    <div className="text-xs text-muted-foreground">{t('miniPassRate')}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">
                      {`${examReport.summary?.pass_rate ?? 0}%`}
                    </div>
                  </div>
                  <div className="rounded-md bg-muted p-3">
                    <div className="text-xs text-muted-foreground">{t('miniExcellentRate')}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">
                      {`${examReport.summary?.excellent_rate ?? 0}%`}
                    </div>
                  </div>
                  <div className="rounded-md bg-muted p-3">
                    <div className="text-xs text-muted-foreground">{t('miniProgressLabel')}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">
                      {t('miniProgressValue', { up: progressCounts.up, down: progressCounts.down })}
                    </div>
                  </div>
                  <div className="rounded-md bg-muted p-3">
                    <div className="text-xs text-muted-foreground">{t('miniCriticalLabel')}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{criticalCount}</div>
                  </div>
                </div>

                {Array.isArray(examReport.subjects) && examReport.subjects.length > 0 ? (
                  <EChart option={subjectRateOption} height={220} />
                ) : (
                  <Empty description={t('emptyNoSubjectRate')} />
                )}
              </div>
            ) : !examLoading && !examError ? (
              <Empty
                description={examClassId !== null ? t('emptyNoExamForClass') : t('emptySelectClassFirst')}
              />
            ) : examLoading && !examReport ? (
              <LoadingState text={t('loadingExam')} />
            ) : null}
          </Card>

          <Card title={t('recentScoresTitle')}>
            {recentScores.length > 0 ? (
              <Table>
                <THead>
                  <TR>
                    <TH>{t('colStudent')}</TH>
                    <TH>{t('colSubject')}</TH>
                    <TH>{t('colScore')}</TH>
                    <TH>{t('colExamType')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {recentScores.map((row, idx) => (
                    <TR key={row.id ?? idx}>
                      <TD>{row.student_name ?? '-'}</TD>
                      <TD>{row.subject_name ?? '-'}</TD>
                      <TD>{row.score ?? '-'}</TD>
                      <TD>{row.exam_type ?? '-'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <Empty description={t('emptyRecentScores')} />
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card
            title={t('conductTopTitle')}
            extra={<Badge variant="outline">{semester || t('allSemesters')}</Badge>}
          >
            {conductError ? <Alert variant="error">{conductError}</Alert> : null}
            {conductRows.length > 0 ? (
              <div data-testid="conduct-list" className="space-y-2">
                {conductRows.map((row, idx) => (
                  <div
                    key={row.student_id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant="secondary" aria-label={t('rankPositionAria', { rank: idx + 1 })}>
                        {idx + 1}
                      </Badge>
                      <span className="truncate">{row.student_name}</span>
                    </div>
                    <span
                      data-testid={`conduct-score-${row.student_id}`}
                      className={conductScoreClass(row.total_score)}
                    >
                      {formatSignedScore(row.total_score)}
                    </span>
                  </div>
                ))}
              </div>
            ) : !conductError ? (
              <Empty description={t('conductEmpty')} />
            ) : null}
            <div className="mt-3">
              <Link to={conductTo} className="text-sm font-medium text-primary hover:underline">
                {t('conductMore')}
              </Link>
            </div>
          </Card>

          <Card title={t('recentHomeworkTitle')}>
            <p className="mb-3 text-xs text-muted-foreground">{t('recentHomeworkSubtitle')}</p>
            {homeworkError ? <Alert variant="error">{homeworkError}</Alert> : null}
            {homeworks.length > 0 ? (
              <div className="space-y-2">
                {homeworks.map((hw) => {
                  const meta = getHomeworkStatusMeta(hw.due_status)
                  const classAndSubject = `${hw.class_name ?? ''}${
                    hw.subject_name ? `·${hw.subject_name}` : ''
                  }`
                  const dueText = hw.due_date
                    ? formatDueDateTime(hw.due_date) || t('hwNoDueDate')
                    : t('hwNoDueDate')
                  return (
                    <div
                      key={hw.id}
                      className="space-y-1 rounded-md border border-border px-3 py-2 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{hw.title}</span>
                        <Badge variant={meta.variant}>{homeworkStatusLabel(meta.kind, t)}</Badge>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>{classAndSubject}</span>
                        <span>{dueText}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : !homeworkError ? (
              <Empty description={t('noActiveHomework')} />
            ) : null}
            <div className="mt-3">
              <Link to="/homework" className="text-sm font-medium text-primary hover:underline">
                {t('recentHomeworkMore')}
              </Link>
            </div>
          </Card>

          <Card title={t('quickLinksTitle')}>
            <p className="mb-3 text-xs text-muted-foreground">{t('quickLinksDescription')}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              <Link
                to={scoresTo}
                aria-label={t('quickLinkScores')}
                className="rounded-md border border-border p-3 hover:bg-muted"
              >
                <div className="text-sm font-medium text-primary">{t('quickLinkScores')}</div>
                <div className="mt-1 text-xs text-muted-foreground">{t('quickLinkScoresDesc')}</div>
              </Link>
              <Link
                to={analysisTo}
                aria-label={t('quickLinkAnalysis')}
                className="rounded-md border border-border p-3 hover:bg-muted"
              >
                <div className="text-sm font-medium text-primary">{t('quickLinkAnalysis')}</div>
                <div className="mt-1 text-xs text-muted-foreground">{t('quickLinkAnalysisDesc')}</div>
              </Link>
              <Link
                to="/homework"
                aria-label={t('quickLinkHomework')}
                className="rounded-md border border-border p-3 hover:bg-muted"
              >
                <div className="text-sm font-medium text-primary">{t('quickLinkHomework')}</div>
                <div className="mt-1 text-xs text-muted-foreground">{t('quickLinkHomeworkDesc')}</div>
              </Link>
              <Link
                to={conductTo}
                aria-label={t('quickLinkConduct')}
                className="rounded-md border border-border p-3 hover:bg-muted"
              >
                <div className="text-sm font-medium text-primary">{t('quickLinkConduct')}</div>
                <div className="mt-1 text-xs text-muted-foreground">{t('quickLinkConductDesc')}</div>
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
