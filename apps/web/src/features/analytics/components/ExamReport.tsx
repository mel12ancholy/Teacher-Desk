import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  EChart,
  Empty,
  InputNumber,
  LoadingState,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  toast,
} from '@teacher-desk/ui'
import {
  clearExamFullScore,
  deleteGradeAverage,
  getClassExams,
  getExamReport,
  getGradeAverages,
  listExamTypeFullScores,
  listSubjects,
  saveGradeAverages,
  setExamFullScore,
} from '../api'
import { extractErrorDetail } from '../errorDetail'
import {
  buildSegmentBarOption,
  buildSubjectBalanceRadarOption,
} from '../chartOptions'
import {
  buildSubjectRankings,
  filterVisibleRankings,
  formatPercentMetric,
  formatScoreWithFullScore,
  getRankChangeMeta,
  gradeComparisonClassName,
  parseExamKeyParts,
  pickInitialExam,
  resolveFallbackFullScore,
  sortRankings,
  type RankingSortField,
} from '../logic'
import type {
  ClassExamItem,
  ExamReportData,
  ExamSubjectMetric,
  ExamTypeFullScoreItem,
  SubjectItem,
} from '../types'
import { MetricCard } from './MetricCard'
import type { MetricTone } from './MetricCard'

export interface ExamReportProps {
  classId: number
  semester: string
  defaultExamType?: string
  defaultExamDate?: string
}

const SUBJECT_RANK_BADGE_VARIANTS = ['destructive', 'warning', 'success', 'secondary'] as const

export function ExamReport({
  classId,
  semester,
  defaultExamType = '',
  defaultExamDate = '',
}: ExamReportProps) {
  const { t } = useTranslation('analytics')

  const [exams, setExams] = useState<ClassExamItem[]>([])
  const [examsLoading, setExamsLoading] = useState(false)
  const [examsError, setExamsError] = useState<string | null>(null)
  const [selectedExamKey, setSelectedExamKey] = useState('')
  const [report, setReport] = useState<ExamReportData | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const [onlyChanged, setOnlyChanged] = useState(false)
  const [sortField, setSortField] = useState<RankingSortField | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const [subjectRankTarget, setSubjectRankTarget] = useState<ExamSubjectMetric | null>(null)

  const [fullScoreOpen, setFullScoreOpen] = useState(false)
  const [fullScoreDrafts, setFullScoreDrafts] = useState<Record<number, number | null>>({})
  const [fullScoreBusyId, setFullScoreBusyId] = useState<number | null>(null)
  const [fullScoreError, setFullScoreError] = useState<string | null>(null)
  const [subjectsDict, setSubjectsDict] = useState<SubjectItem[]>([])
  const [typeDefaults, setTypeDefaults] = useState<ExamTypeFullScoreItem[]>([])

  const [gradeAvgOpen, setGradeAvgOpen] = useState(false)
  const [gradeAvgDrafts, setGradeAvgDrafts] = useState<Record<number, number | null>>({})
  const [gradeAvgExistingIds, setGradeAvgExistingIds] = useState<Record<number, number>>({})
  const [gradeAvgLoading, setGradeAvgLoading] = useState(false)
  const [gradeAvgSaving, setGradeAvgSaving] = useState(false)
  const [gradeAvgError, setGradeAvgError] = useState<string | null>(null)

  const mountedRef = useRef(true)
  const fallbackDictLoadedRef = useRef(false)
  const gradeAvgSeqRef = useRef(0)
  const gradeAvgOpenRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setSelectedExamKey('')
    setReport(null)
    setReportError(null)
    setExamsError(null)
    setOnlyChanged(false)
    setSortField(null)
    setSubjectRankTarget(null)
    setFullScoreOpen(false)
    gradeAvgSeqRef.current += 1
    gradeAvgOpenRef.current = false
    setGradeAvgOpen(false)

    if (!classId) {
      setExams([])
      setExamsLoading(false)
      return
    }

    setExamsLoading(true)
    getClassExams({ class_id: classId, semester: semester || undefined })
      .then((list) => {
        if (cancelled) return
        const arr = Array.isArray(list) ? list : []
        setExams(arr)
        const initial = pickInitialExam(arr, defaultExamType, defaultExamDate)
        setSelectedExamKey(initial ? initial.key : '')
        setExamsLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setExams([])
        setExamsError(extractErrorDetail(err) ?? t('loadExamsFailed'))
        setExamsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [classId, semester, defaultExamType, defaultExamDate, t])

  useEffect(() => {
    let cancelled = false
    if (!classId || !selectedExamKey) {
      setReport(null)
      setReportLoading(false)
      return
    }

    setReportLoading(true)
    setReportError(null)
    getExamReport({ class_id: classId, semester, exam_key: selectedExamKey })
      .then((data) => {
        if (cancelled) return
        setReport(data)
        setReportLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setReport(null)
        setReportError(extractErrorDetail(err) ?? t('loadReportFailed'))
        setReportLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [classId, semester, selectedExamKey, reloadToken, t])

  const summary = report?.summary ?? null

  const segmentOption = useMemo(
    () => buildSegmentBarOption(report?.segments, { peopleUnit: t('peopleUnit') }),
    [report?.segments, t],
  )

  const balanceItems = useMemo(() => {
    const subs = Array.isArray(report?.subjects) ? report.subjects : []
    return subs.map((s) => ({
      name: s.subject_name ?? '',
      fullScore: s.full_score,
      classAvg: s.avg,
      classRate: s.score_rate,
      gradeAvg: s.grade_avg_entered,
      gradeRate: s.grade_avg,
    }))
  }, [report?.subjects])

  const radarOption = useMemo(
    () =>
      buildSubjectBalanceRadarOption(balanceItems, {
        className: t('seriesClass'),
        gradeName: t('seriesGrade'),
        fullScoreLabel: t('colFullScore'),
        rateLabel: t('colScoreRate'),
        noDataLabel: t('noScoreText'),
      }),
    [balanceItems, t],
  )

  const effectiveOnlyChanged = onlyChanged && Boolean(report?.prev_exam)
  const visibleRankings = useMemo(() => {
    const filtered = filterVisibleRankings(report?.rankings, effectiveOnlyChanged)
    return sortField ? sortRankings(filtered, sortField, sortDir) : filtered
  }, [report?.rankings, effectiveOnlyChanged, sortField, sortDir])

  const subjectRankRows = useMemo(
    () => buildSubjectRankings(report, subjectRankTarget),
    [report, subjectRankTarget],
  )

  const toggleSort = (field: RankingSortField) => {
    if (sortField !== field) {
      setSortField(field)
      setSortDir('asc')
      return
    }
    if (sortDir === 'asc') {
      setSortDir('desc')
    } else {
      setSortField(null)
      setSortDir('asc')
    }
  }

  const renderSortableHeader = (label: string, field: RankingSortField) => (
    <TH key={field}>
      <button
        type="button"
        className="inline-flex items-center gap-1 text-left font-medium"
        onClick={() => toggleSort(field)}
      >
        <span>{label}</span>
        <span aria-hidden="true" className="text-xs text-muted-foreground">
          {sortField === field ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </TH>
  )

  const handleOpenFullScore = () => {
    if (!report) return
    const drafts: Record<number, number | null> = {}
    for (const s of report.subjects ?? []) drafts[s.subject_id] = s.full_score ?? null
    setFullScoreDrafts(drafts)
    setFullScoreError(null)
    setFullScoreOpen(true)

    if (!fallbackDictLoadedRef.current) {
      fallbackDictLoadedRef.current = true
      void Promise.all([
        listSubjects().catch(() => [] as SubjectItem[]),
        listExamTypeFullScores().catch(() => [] as ExamTypeFullScoreItem[]),
      ]).then(([subs, typeRows]) => {
        if (!mountedRef.current) return
        setSubjectsDict(Array.isArray(subs) ? subs : [])
        setTypeDefaults(Array.isArray(typeRows) ? typeRows : [])
      })
    }
  }

  const handleSaveFullScore = async (s: ExamSubjectMetric) => {
    const draft = fullScoreDrafts[s.subject_id] ?? null
    if (draft === null || !Number.isFinite(draft) || draft <= 0 || draft > 300) {
      toast.warning(t('invalidFullScore'))
      return
    }
    if (draft === s.full_score || !report) return
    const { examType, examDate } = parseExamKeyParts(report.exam)
    if (!examType || !examDate) {
      setFullScoreError(t('fullScoreSaveFailed'))
      return
    }

    setFullScoreBusyId(s.subject_id)
    setFullScoreError(null)
    try {
      await setExamFullScore({
        class_id: classId,
        subject_id: s.subject_id,
        exam_type: examType,
        exam_date: examDate,
        full_score: draft,
      })
      if (!mountedRef.current) return
      toast.success(t('fullScoreSaved', { subject: s.subject_name ?? '', score: draft }))
      setReloadToken((n) => n + 1)
    } catch (err) {
      if (!mountedRef.current) return
      setFullScoreError(extractErrorDetail(err) ?? t('fullScoreSaveFailed'))
    } finally {
      if (mountedRef.current) setFullScoreBusyId(null)
    }
  }

  const handleClearFullScore = async (s: ExamSubjectMetric) => {
    if (!report) return
    const { examType, examDate } = parseExamKeyParts(report.exam)
    if (!examType || !examDate) {
      setFullScoreError(t('fullScoreClearFailed'))
      return
    }

    setFullScoreBusyId(s.subject_id)
    setFullScoreError(null)
    try {
      const res = await clearExamFullScore({
        class_id: classId,
        subject_id: s.subject_id,
        exam_type: examType,
        exam_date: examDate,
      })
      if (!mountedRef.current) return
      const fallbackFull = res && typeof res.full_score === 'number' ? res.full_score : 100
      toast.success(t('fullScoreCleared', { subject: s.subject_name ?? '', score: fallbackFull }))
      setFullScoreDrafts((prev) => ({ ...prev, [s.subject_id]: fallbackFull }))
      setReloadToken((n) => n + 1)
    } catch (err) {
      if (!mountedRef.current) return
      setFullScoreError(extractErrorDetail(err) ?? t('fullScoreClearFailed'))
    } finally {
      if (mountedRef.current) setFullScoreBusyId(null)
    }
  }

  const gradeAvgParts = report ? parseExamKeyParts(report.exam) : { examType: '', examDate: '' }
  const canEditGradeAvg = Boolean(report && semester && gradeAvgParts.examType && gradeAvgParts.examDate)

  const closeGradeAvgDialog = () => {
    gradeAvgSeqRef.current += 1
    gradeAvgOpenRef.current = false
    setGradeAvgOpen(false)
    setGradeAvgLoading(false)
    setGradeAvgError(null)
  }

  const handleOpenGradeAvg = () => {
    if (!report || !canEditGradeAvg) return
    const seq = ++gradeAvgSeqRef.current
    const query = {
      semester,
      exam_type: gradeAvgParts.examType,
      exam_date: gradeAvgParts.examDate,
    }
    const initialDrafts: Record<number, number | null> = {}
    for (const s of report.subjects ?? []) initialDrafts[s.subject_id] = s.grade_avg_entered ?? null
    setGradeAvgDrafts(initialDrafts)
    setGradeAvgExistingIds({})
    setGradeAvgError(null)
    gradeAvgOpenRef.current = true
    setGradeAvgOpen(true)
    setGradeAvgLoading(true)

    getGradeAverages(query)
      .then((rows) => {
        if (
          !mountedRef.current ||
          seq !== gradeAvgSeqRef.current ||
          !gradeAvgOpenRef.current
        ) {
          return
        }
        const arr = Array.isArray(rows) ? rows : []
        const idBySubject: Record<number, number> = {}
        const valueBySubject = new Map<number, number>()
        for (const row of arr) {
          idBySubject[row.subject_id] = row.id
          valueBySubject.set(row.subject_id, row.avg_score)
        }
        const nextDrafts: Record<number, number | null> = {}
        for (const s of report.subjects ?? []) {
          nextDrafts[s.subject_id] = valueBySubject.has(s.subject_id)
            ? (valueBySubject.get(s.subject_id) ?? null)
            : null
        }
        setGradeAvgExistingIds(idBySubject)
        setGradeAvgDrafts(nextDrafts)
        setGradeAvgLoading(false)
      })
      .catch((err: unknown) => {
        if (
          !mountedRef.current ||
          seq !== gradeAvgSeqRef.current ||
          !gradeAvgOpenRef.current
        ) {
          return
        }
        setGradeAvgError(extractErrorDetail(err) ?? t('gradeAvgLoadFailed'))
        setGradeAvgLoading(false)
      })
  }

  const gradeAvgHasInvalid = Object.values(gradeAvgDrafts).some(
    (v) => v !== null && v !== undefined && (!Number.isFinite(v) || v < 0),
  )
  const gradeAvgFilledCount = Object.values(gradeAvgDrafts).filter(
    (v) => typeof v === 'number' && Number.isFinite(v),
  ).length

  const handleSaveGradeAverages = async () => {
    if (!report || !canEditGradeAvg) return
    if (gradeAvgHasInvalid) {
      toast.warning(t('gradeAvgInvalid'))
      return
    }

    const query = {
      semester,
      exam_type: gradeAvgParts.examType,
      exam_date: gradeAvgParts.examDate,
    }
    const items = Object.entries(gradeAvgDrafts)
      .map(([key, val]) => ({ subject_id: Number(key), avg_score: val }))
      .filter((item): item is { subject_id: number; avg_score: number } =>
        item.avg_score !== null && item.avg_score !== undefined && Number.isFinite(item.avg_score),
      )
      .sort((a, b) => a.subject_id - b.subject_id)

    const clearedIds: number[] = []
    for (const [subjectIdText, recordId] of Object.entries(gradeAvgExistingIds)) {
      const subjectId = Number(subjectIdText)
      if (gradeAvgDrafts[subjectId] === null || gradeAvgDrafts[subjectId] === undefined) {
        clearedIds.push(recordId)
      }
    }
    clearedIds.sort((a, b) => a - b)

    if (!items.length && !clearedIds.length) {
      closeGradeAvgDialog()
      return
    }

    const seq = gradeAvgSeqRef.current
    setGradeAvgSaving(true)
    setGradeAvgError(null)
    const confirmedDeletedIds: number[] = []
    try {
      if (items.length) {
        await saveGradeAverages({ ...query, items })
      }
      for (const recordId of clearedIds) {
        await deleteGradeAverage(recordId)
        confirmedDeletedIds.push(recordId)
      }
      if (
        !mountedRef.current ||
        seq !== gradeAvgSeqRef.current ||
        !gradeAvgOpenRef.current
      ) {
        return
      }
      toast.success(t('gradeAvgSaved'))
      closeGradeAvgDialog()
      setReloadToken((n) => n + 1)
    } catch (err) {
      if (
        !mountedRef.current ||
        seq !== gradeAvgSeqRef.current ||
        !gradeAvgOpenRef.current
      ) {
        return
      }
      const message = extractErrorDetail(err) ?? t('gradeAvgSaveFailed')
      const deletedSet = new Set(confirmedDeletedIds)
      try {
        const rows = await getGradeAverages(query)
        if (
          !mountedRef.current ||
          seq !== gradeAvgSeqRef.current ||
          !gradeAvgOpenRef.current
        ) {
          return
        }
        const arr = Array.isArray(rows) ? rows : []
        const idBySubject: Record<number, number> = {}
        const valueBySubject = new Map<number, number>()
        for (const row of arr) {
          idBySubject[row.subject_id] = row.id
          valueBySubject.set(row.subject_id, row.avg_score)
        }
        const nextDrafts: Record<number, number | null> = {}
        for (const s of report.subjects ?? []) {
          nextDrafts[s.subject_id] = valueBySubject.has(s.subject_id)
            ? (valueBySubject.get(s.subject_id) ?? null)
            : null
        }
        setGradeAvgExistingIds(idBySubject)
        setGradeAvgDrafts(nextDrafts)
      } catch {
        if (mountedRef.current) {
          setGradeAvgExistingIds((prev) => {
            const next = { ...prev }
            for (const [subjKey, recordId] of Object.entries(next)) {
              if (deletedSet.has(recordId)) delete next[Number(subjKey)]
            }
            return next
          })
        }
      }
      if (
        !mountedRef.current ||
        seq !== gradeAvgSeqRef.current ||
        !gradeAvgOpenRef.current
      ) {
        return
      }
      setGradeAvgError(message)
    } finally {
      if (mountedRef.current) setGradeAvgSaving(false)
    }
  }

  const anyFullScoreBusy = fullScoreBusyId !== null

  const renderFullScoreRow = (s: ExamSubjectMetric) => {
    const draft = fullScoreDrafts[s.subject_id] ?? null
    const invalid = draft === null || !Number.isFinite(draft) || draft <= 0 || draft > 300
    const unchanged = draft !== null && draft === s.full_score
    const rowBusy = fullScoreBusyId === s.subject_id
    return (
      <TR key={s.subject_id}>
        <TD>{s.subject_name}</TD>
        <TD className="text-center" data-testid={`current-full-${s.subject_id}`}>
          {s.full_score ?? '-'}
        </TD>
        <TD className="text-center">
          {resolveFallbackFullScore(s.subject_id, gradeAvgParts.examType, subjectsDict, typeDefaults)}
        </TD>
        <TD>
          <div className="flex flex-wrap items-center gap-2">
            <InputNumber
              value={draft}
              onChange={(v) =>
                setFullScoreDrafts((prev) => ({ ...prev, [s.subject_id]: v }))
              }
              min={0}
              max={300}
              step={10}
              disabled={anyFullScoreBusy}
              aria-label={t('fullScoreInputAria', { subject: s.subject_name ?? '' })}
              className="w-28"
            />
            <Button
              size="sm"
              loading={rowBusy}
              disabled={anyFullScoreBusy || invalid || unchanged}
              onClick={() => void handleSaveFullScore(s)}
            >
              {t('common:save')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={anyFullScoreBusy}
              onClick={() => void handleClearFullScore(s)}
            >
              {t('restoreDefaultButton')}
            </Button>
          </div>
        </TD>
      </TR>
    )
  }

  const metricCards: Array<{ label: string; value: string | number; tone?: MetricTone }> = summary
    ? [
        { label: t('metricStudentCount'), value: summary.student_count ?? '-' },
        { label: t('metricAvgRate'), value: formatPercentMetric(summary.avg), tone: 'primary' },
        { label: t('metricMedian'), value: formatPercentMetric(summary.median), tone: 'primary' },
        { label: t('metricStdDev'), value: summary.std_dev ?? '-', tone: 'muted' },
        { label: t('metricMaxAvgRate'), value: formatPercentMetric(summary.max), tone: 'success' },
        { label: t('metricMinAvgRate'), value: formatPercentMetric(summary.min), tone: 'destructive' },
      ]
    : []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-72">
          <Select
            aria-label={t('selectExamAria')}
            placeholder={t('selectExamPlaceholder')}
            value={selectedExamKey}
            onChange={(e) => {
              setSelectedExamKey(e.target.value)
              setOnlyChanged(false)
            }}
            disabled={examsLoading || !classId}
          >
            {exams.map((exam) => (
              <option key={exam.key} value={exam.key}>
                {t('examOptionLabel', { label: exam.label, count: exam.student_count })}
              </option>
            ))}
          </Select>
        </div>
        {report ? (
          <Button size="sm" variant="outline" onClick={handleOpenFullScore}>
            {t('fullScoreButton')}
          </Button>
        ) : null}
        {report ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void handleOpenGradeAvg()}
            disabled={!canEditGradeAvg}
          >
            {t('gradeAvgEntryButton')}
          </Button>
        ) : null}
        {report?.prev_exam ? (
          <Badge variant="secondary">
            {t('comparePrevTag', { label: report.prev_exam.label })}
          </Badge>
        ) : null}
      </div>

      {examsError ? <Alert variant="error">{examsError}</Alert> : null}
      {reportError ? <Alert variant="error">{reportError}</Alert> : null}

      {!report && (examsLoading || reportLoading) ? <LoadingState /> : null}

      {!report && !examsLoading && !reportLoading && !examsError && !reportError ? (
        <Empty
          description={exams.length === 0 ? t('emptyNoExamsInSemester') : t('emptySelectExam')}
        />
      ) : null}

      {report ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {metricCards.map((card) => (
              <MetricCard key={card.label} label={card.label} value={card.value} tone={card.tone} />
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <MetricCard
              label={t('excellentRateTitle')}
              value={formatPercentMetric(summary?.excellent_rate)}
              tone="success"
            />
            <MetricCard
              label={t('passRateTitle')}
              value={formatPercentMetric(summary?.pass_rate)}
              tone="primary"
            />
            <MetricCard
              label={t('lowRateTitle')}
              value={formatPercentMetric(summary?.low_rate)}
              tone="destructive"
            />
          </div>

          <Card title={t('subjectsTableTitle')} noPadding={false}>
            <Table>
              <THead>
                <TR>
                  <TH>{t('colSubject')}</TH>
                  <TH>{t('colFullScore')}</TH>
                  <TH>{t('colAvgScore')}</TH>
                  <TH>{t('colGradeAvgEntered')}</TH>
                  <TH>{t('colScoreRate')}</TH>
                  <TH>{t('colSchoolRate')}</TH>
                  <TH>{t('colMax')}</TH>
                  <TH>{t('colMin')}</TH>
                  <TH>{t('colStdDev')}</TH>
                  <TH>{t('colExcellentRate')}</TH>
                  <TH>{t('colPassRate')}</TH>
                  <TH>{t('colLowRate')}</TH>
                  <TH>{t('common:actions')}</TH>
                </TR>
              </THead>
              <TBody>
                {(report.subjects ?? []).map((s) => (
                  <TR key={s.subject_id}>
                    <TD className="font-medium">{s.subject_name ?? '-'}</TD>
                    <TD>{s.full_score ?? '-'}</TD>
                    <TD>{s.avg ?? '-'}</TD>
                    <TD>
                      {s.grade_avg_entered !== null && s.grade_avg_entered !== undefined ? (
                        <span>{s.grade_avg_entered}</span>
                      ) : (
                        <span className="text-muted-foreground">{t('pendingEntry')}</span>
                      )}
                    </TD>
                    <TD>
                      <strong>{formatPercentMetric(s.score_rate)}</strong>
                    </TD>
                    <TD>
                      <span
                        data-testid={`school-rate-${s.subject_id}`}
                        className={gradeComparisonClassName(s)}
                      >
                        {s.grade_avg !== null && s.grade_avg !== undefined
                          ? formatPercentMetric(s.grade_avg)
                          : '-'}
                      </span>
                    </TD>
                    <TD>{s.max ?? '-'}</TD>
                    <TD>{s.min ?? '-'}</TD>
                    <TD>{s.std_dev ?? '-'}</TD>
                    <TD>
                      <span className="text-success">{formatPercentMetric(s.excellent_rate)}</span>
                    </TD>
                    <TD>
                      <span className="text-primary">{formatPercentMetric(s.pass_rate)}</span>
                    </TD>
                    <TD>
                      <span className="text-destructive">{formatPercentMetric(s.low_rate)}</span>
                    </TD>
                    <TD>
                      <Button
                        size="sm"
                        variant="link"
                        onClick={() => setSubjectRankTarget(s)}
                      >
                        {t('subjectRankButton')}
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title={t('segmentChartTitle')}>
              {(report.segments ?? []).length > 0 ? (
                <EChart option={segmentOption} height={300} />
              ) : (
                <Empty description={t('noSegmentData')} />
              )}
            </Card>
            <Card title={t('balanceChartTitle')}>
              {balanceItems.length > 0 ? (
                <EChart option={radarOption} height={300} />
              ) : (
                <Empty description={t('noBalanceData')} />
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title={t('criticalExcellenceTitle')}>
              {(report.critical?.excellence ?? []).length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {(report.critical?.excellence ?? []).map((c) => (
                    <Badge key={c.student_id} variant="warning">
                      {t('criticalTag', { name: c.student_name, score: c.avg_score, gap: c.gap })}
                    </Badge>
                  ))}
                </div>
              ) : (
                <Empty description={t('noCriticalExcellence')} />
              )}
            </Card>
            <Card title={t('criticalPassTitle')}>
              {(report.critical?.pass ?? []).length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {(report.critical?.pass ?? []).map((c) => (
                    <Badge key={c.student_id} variant="destructive">
                      {t('criticalTag', { name: c.student_name, score: c.avg_score, gap: c.gap })}
                    </Badge>
                  ))}
                </div>
              ) : (
                <Empty description={t('noCriticalPass')} />
              )}
            </Card>
          </div>

          <Card
            title={
              report.prev_exam
                ? t('rankTableTitleWithPrev', { label: report.prev_exam.label })
                : t('rankTableTitleFirst')
            }
            extra={
              report.prev_exam ? (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <Checkbox
                    checked={onlyChanged}
                    onChange={(e) => setOnlyChanged(e.target.checked)}
                  />
                  <span>{t('onlyChangedLabel')}</span>
                </label>
              ) : undefined
            }
          >
            {visibleRankings.length > 0 ? (
              <Table>
                <THead>
                  <TR>
                    {renderSortableHeader(t('colRank'), 'rank')}
                    <TH>{t('colStudent')}</TH>
                    {renderSortableHeader(t('colRawTotal'), 'total_score')}
                    {renderSortableHeader(t('colNormTotal'), 'norm_total')}
                    <TH>{t('colPrevRank')}</TH>
                    <TH>{t('colChange')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {visibleRankings.map((row) => {
                    const meta = getRankChangeMeta(row.rank_change)
                    const changeClass =
                      meta.kind === 'up'
                        ? 'text-success font-medium'
                        : meta.kind === 'down'
                          ? 'text-destructive font-medium'
                          : 'text-muted-foreground'
                    const changeText =
                      meta.kind === 'up'
                        ? t('rankUp', { count: meta.amount })
                        : meta.kind === 'down'
                          ? t('rankDown', { count: meta.amount })
                          : meta.kind === 'same'
                            ? t('rankUnchanged')
                            : '—'
                    return (
                      <TR key={row.student_id}>
                        <TD>{row.rank}</TD>
                        <TD>{row.student_name}</TD>
                        <TD>{row.total_score}</TD>
                        <TD>{row.norm_total}</TD>
                        <TD>{row.prev_rank ?? '—'}</TD>
                        <TD>
                          <span
                            data-testid={`rank-change-${row.student_id}`}
                            className={changeClass}
                          >
                            {changeText}
                          </span>
                        </TD>
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            ) : (
              <Empty description={t('emptyNoRankRows')} />
            )}
          </Card>
        </div>
      ) : null}

      <Dialog
        open={subjectRankTarget !== null}
        onOpenChange={(open) => {
          if (!open) setSubjectRankTarget(null)
        }}
        title={t('subjectRankDialogTitle', {
          subject: subjectRankTarget?.subject_name ?? '',
          exam: report?.exam?.label ?? '',
        })}
      >
        {subjectRankRows.length > 0 ? (
          <Table>
            <THead>
              <TR>
                <TH>{t('colRank')}</TH>
                <TH>{t('colStudent')}</TH>
                <TH>{t('colScore')}</TH>
              </TR>
            </THead>
            <TBody>
              {subjectRankRows.map((row, index) => (
                <TR key={`${row.student_name}-${index}`}>
                  <TD className="text-center">
                    <Badge
                      variant={
                        SUBJECT_RANK_BADGE_VARIANTS[
                          Math.min(index, SUBJECT_RANK_BADGE_VARIANTS.length - 1)
                        ]
                      }
                    >
                      {index + 1}
                    </Badge>
                  </TD>
                  <TD>{row.student_name}</TD>
                  <TD className="text-center">
                    {formatScoreWithFullScore(row.score, subjectRankTarget?.full_score)}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <Empty description={t('noSubjectScores')} />
        )}
      </Dialog>

      <Dialog
        open={fullScoreOpen}
        onOpenChange={(open) => {
          if (!anyFullScoreBusy) {
            setFullScoreOpen(open)
            if (!open) setFullScoreError(null)
          }
        }}
        title={t('fullScoreDialogTitle')}
        className="max-w-3xl"
      >
        <div className="space-y-3">
          <Alert variant="info" role="note">
            {t('fullScoreDialogHint')}
          </Alert>
          {fullScoreError ? <Alert variant="error">{fullScoreError}</Alert> : null}
          <Table>
            <THead>
              <TR>
                <TH>{t('colSubject')}</TH>
                <TH>{t('colCurrentFullScore')}</TH>
                <TH>{t('colDefaultFullScore')}</TH>
                <TH>{t('colModifyTo')}</TH>
              </TR>
            </THead>
            <TBody>
              {(report?.subjects ?? []).map((s) => renderFullScoreRow(s))}
            </TBody>
          </Table>
        </div>
      </Dialog>

      <Dialog
        open={gradeAvgOpen}
        onOpenChange={(open) => {
          if (!open && !gradeAvgSaving) {
            closeGradeAvgDialog()
          }
        }}
        title={t('gradeAvgDialogTitle')}
        className="max-w-2xl"
        footer={
          <>
            <Button
              variant="outline"
              disabled={gradeAvgSaving}
              onClick={() => closeGradeAvgDialog()}
            >
              {t('common:cancel')}
            </Button>
            <Button
              disabled={gradeAvgLoading || gradeAvgSaving || gradeAvgHasInvalid}
              loading={gradeAvgSaving}
              onClick={() => void handleSaveGradeAverages()}
            >
              {t('gradeAvgSaveCount', { count: gradeAvgFilledCount })}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t('gradeAvgDialogHint')}</p>
          {gradeAvgError ? <Alert variant="error">{gradeAvgError}</Alert> : null}
          {gradeAvgLoading && !gradeAvgFilledCount ? (
            <LoadingState />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>{t('colSubject')}</TH>
                  <TH>{t('colGradeAvgEntered')}</TH>
                  <TH>{t('colModifyTo')}</TH>
                </TR>
              </THead>
              <TBody>
                {(report?.subjects ?? []).map((s) => {
                  const draft = gradeAvgDrafts[s.subject_id] ?? null
                  return (
                    <TR key={s.subject_id}>
                      <TD>{s.subject_name}</TD>
                      <TD>{s.grade_avg_entered ?? t('pendingEntry')}</TD>
                      <TD>
                        <InputNumber
                          value={draft}
                          onChange={(v) =>
                            setGradeAvgDrafts((prev) => ({ ...prev, [s.subject_id]: v }))
                          }
                          min={0}
                          step={1}
                          disabled={gradeAvgSaving}
                          aria-label={t('gradeAvgInputAria', { subject: s.subject_name ?? '' })}
                          className="w-32"
                        />
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          )}
        </div>
      </Dialog>
    </div>
  )
}

export default ExamReport
