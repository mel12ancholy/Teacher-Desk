import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Badge,
  Card,
  EChart,
  Empty,
  LoadingState,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@teacher-desk/ui'
import { getStudentAnalysis, getSubjectTrend, listSubjects, serializeSubjectTrendParams } from '../api'
import {
  buildStudentRankTrendOption,
  buildStudentSubjectBarOption,
  buildSubjectCompareTrendOption,
  formatPercentValue,
} from '../chartOptions'
import { extractErrorDetail } from '../errorDetail'
import {
  buildStudentSubjectBarItems,
  filterRankTrendByExamKeys,
  formatPercentMetric,
  parseSelectNumber,
} from '../logic'
import type {
  StudentAnalysisData,
  StudentItem,
  SubjectItem,
  SubjectTrendData,
} from '../types'
import { MetricCard } from './MetricCard'
import { MultiSelectDropdown } from './MultiSelectDropdown'

export interface StudentAnalysisProps {
  students: StudentItem[]
  semester: string
  classId: number | null
  defaultSubjectId?: number | null
}

export function StudentAnalysis({
  students,
  semester,
  classId,
  defaultSubjectId = null,
}: StudentAnalysisProps) {
  const { t } = useTranslation('analytics')

  const [subjects, setSubjects] = useState<SubjectItem[]>([])
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null)
  const [analysis, setAnalysis] = useState<StudentAnalysisData | null>(null)
  const [loading, setLoading] = useState(false)
  const [analysisError, setAnalysisError] = useState<string | null>(null)

  const [selectedExamKey, setSelectedExamKey] = useState('')
  const [trendExamKeys, setTrendExamKeys] = useState<string[]>([])

  const [compareSubjectId, setCompareSubjectId] = useState<number | null>(null)
  const [compareStudentIds, setCompareStudentIds] = useState<number[]>([])
  const [compareData, setCompareData] = useState<SubjectTrendData | null>(null)
  const [compareLoading, setCompareLoading] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [prevCompareClassId, setPrevCompareClassId] = useState<number | null>(classId)

  if (prevCompareClassId !== classId) {
    setPrevCompareClassId(classId)
    setCompareStudentIds([])
  }

  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    listSubjects()
      .then((list) => {
        if (cancelled) return
        const arr = Array.isArray(list) ? list : []
        setSubjects(arr)
        setCompareSubjectId((prev) => {
          if (prev !== null && arr.some((s) => s.id === prev)) return prev
          if (defaultSubjectId !== null && defaultSubjectId !== undefined && arr.some((s) => s.id === defaultSubjectId)) {
            return defaultSubjectId
          }
          return arr[0]?.id ?? null
        })
      })
      .catch(() => {
        if (cancelled) return
        setSubjects([])
      })
    return () => {
      cancelled = true
    }
    // Load dictionary once on mount; defaultSubjectId is initial URL inheritance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    setSelectedStudentId(null)
    setCompareStudentIds([])
  }, [classId])

  useEffect(() => {
    let cancelled = false
    if (!selectedStudentId || !semester) {
      setAnalysis(null)
      setAnalysisError(null)
      setLoading(false)
      return
    }

    setLoading(true)
    setAnalysisError(null)
    getStudentAnalysis(selectedStudentId, { semester })
      .then((data) => {
        if (cancelled) return
        if (data && typeof data.error === 'string' && data.error.trim() !== '') {
          setAnalysis(null)
          setAnalysisError(data.error)
          setLoading(false)
          return
        }
        setAnalysis(data)
        const examList = Array.isArray(data?.exams) ? data.exams : []
        setSelectedExamKey(examList.length ? examList[examList.length - 1].key : '')
        setTrendExamKeys(examList.map((e) => e.key))
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setAnalysis(null)
        setAnalysisError(extractErrorDetail(err) ?? t('loadStudentAnalysisFailed'))
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [selectedStudentId, semester, t])

  const effectiveCompareClassId = classId || students[0]?.class_id || null

  useEffect(() => {
    let cancelled = false
    const ready = Boolean(
      effectiveCompareClassId &&
        compareSubjectId &&
        compareStudentIds.length > 0 &&
        semester,
    )
    if (!ready || !effectiveCompareClassId || !compareSubjectId) {
      setCompareData(null)
      setCompareError(null)
      setCompareLoading(false)
      return
    }

    setCompareLoading(true)
    setCompareError(null)
    const params = serializeSubjectTrendParams({
      classId: effectiveCompareClassId,
      semesters: semester,
      subjectId: compareSubjectId,
      studentIds: compareStudentIds,
    })

    getSubjectTrend(params)
      .then((data) => {
        if (cancelled) return
        setCompareData(data && Array.isArray(data.students) ? data : { exams: data?.exams ?? [], students: [] })
        setCompareLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setCompareData(null)
        setCompareError(extractErrorDetail(err) ?? t('loadSubjectTrendFailed'))
        setCompareLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [effectiveCompareClassId, compareSubjectId, compareStudentIds, semester, t])

  const filteredTrend = useMemo(
    () => filterRankTrendByExamKeys(analysis?.rank_trend, trendExamKeys),
    [analysis?.rank_trend, trendExamKeys],
  )

  const trendOption = useMemo(
    () =>
      buildStudentRankTrendOption(filteredTrend, {
        rankAxisName: t('rankAxisName'),
        formatRankLabel: (rank) => t('rankLineLabel', { rank }),
        formatTooltip: (item) =>
          [
            item.label,
            t('rankTooltipRank', { rank: item.rank, count: item.class_student_count }),
            t('rankTooltipTotal', { total: item.total_score }),
          ].join('<br/>'),
      }),
    [filteredTrend, t],
  )

  const barItems = useMemo(
    () => buildStudentSubjectBarItems(analysis, selectedExamKey),
    [analysis, selectedExamKey],
  )

  const subjectBarOption = useMemo(
    () =>
      buildStudentSubjectBarOption(barItems, {
        scoreUnit: t('subjectScoreUnit'),
        formatTooltip: (it) =>
          [
            it.name,
            t('weakScoreText', { score: it.score, rate: it.scoreRate }),
            `${t('colFullScore')}: ${it.fullScore}`,
          ].join('<br/>'),
      }),
    [barItems, t],
  )

  const compareSubjectName = useMemo(
    () => subjects.find((s) => s.id === compareSubjectId)?.name ?? '',
    [subjects, compareSubjectId],
  )

  const compareOption = useMemo(
    () =>
      buildSubjectCompareTrendOption(compareData, {
        subjectName: compareSubjectName,
        noScoreText: t('noScoreText'),
        scoreUnit: t('subjectScoreUnit'),
      }),
    [compareData, compareSubjectName, t],
  )

  const compareHasStudents = Boolean(compareData && (compareData.students ?? []).length > 0)
  const compareIsEmptyResult = Boolean(compareData && (compareData.students ?? []).length === 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-56">
          <Select
            aria-label={t('selectStudentAria')}
            placeholder={t('selectStudentPlaceholder')}
            value={selectedStudentId ?? ''}
            onChange={(e) => setSelectedStudentId(parseSelectNumber(e.target.value))}
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {analysisError ? <Alert variant="error">{analysisError}</Alert> : null}
      {loading && !analysis ? <LoadingState /> : null}
      {!analysis && !loading && !analysisError ? (
        <Empty description={t('emptySelectStudent')} />
      ) : null}

      {analysis ? (
        <div className="space-y-4">
          <Alert variant="info" role="note">
            {t('studentBanner', {
              name: analysis.student?.name ?? '',
              className: analysis.student?.class_name ?? '',
              semester,
            })}
          </Alert>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <MetricCard
              label={t('historyMinScore', { subject: analysis.summary?.min_score_subject || '-' })}
              value={analysis.summary?.min_score ?? '-'}
              tone="destructive"
            />
            <MetricCard
              label={t('historyMaxScore', { subject: analysis.summary?.max_score_subject || '-' })}
              value={analysis.summary?.max_score ?? '-'}
              tone="primary"
            />
            <MetricCard
              label={t('examCountLabel')}
              value={analysis.summary?.total_exams ?? 0}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card
              title={t('rankTrendTitle')}
              extra={
                <MultiSelectDropdown
                  options={(analysis.exams ?? []).map((e) => ({ value: e.key, label: e.label }))}
                  selectedValues={trendExamKeys}
                  onChange={(vals) => setTrendExamKeys(vals)}
                  placeholder={t('trendExamFilterPlaceholder')}
                  ariaLabel={t('trendExamFilterAria')}
                  selectAllLabel={t('selectAllButton')}
                  clearLabel={t('common:clear')}
                  formatSelectedCount={(count) => t('selectedCountSummary', { count })}
                />
              }
            >
              {filteredTrend.length > 0 ? (
                <EChart option={trendOption} height={300} />
              ) : (
                <Empty description={t('noTrendData')} />
              )}
            </Card>

            <Card
              title={t('subjectSingleExamTitle')}
              extra={
                <div className="w-56">
                  <Select
                    aria-label={t('selectSingleExamAria')}
                    placeholder={t('selectSingleExamPlaceholder')}
                    value={selectedExamKey}
                    onChange={(e) => setSelectedExamKey(e.target.value)}
                  >
                    {(analysis.exams ?? []).map((e) => (
                      <option key={e.key} value={e.key}>
                        {e.label}
                      </option>
                    ))}
                  </Select>
                </div>
              }
            >
              {barItems.length > 0 ? (
                <EChart option={subjectBarOption} height={300} />
              ) : (
                <Empty description={t('noSubjectChartData')} />
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title={t('subjectCompareTableTitle')}>
              <Table>
                <THead>
                  <TR>
                    <TH>{t('colSubject')}</TH>
                    <TH>{t('colFullScore')}</TH>
                    <TH>{t('colAvgScore')}</TH>
                    <TH>{t('colScoreRate')}</TH>
                    <TH>{t('colMax')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {(analysis.subject_analysis ?? []).map((s) => (
                    <TR key={s.subject_id}>
                      <TD>{s.subject_name}</TD>
                      <TD>{s.full_score}</TD>
                      <TD>{s.avg_score}</TD>
                      <TD>{formatPercentMetric(s.score_rate)}</TD>
                      <TD>{s.max_score}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </Card>

            <Card title={t('weakSubjectsTitle')}>
              {(analysis.weak_subjects ?? []).length > 0 ? (
                <div className="space-y-2">
                  {(analysis.weak_subjects ?? []).map((item, idx) => (
                    <div
                      key={item.subject_id}
                      className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
                    >
                      <span className="font-medium">{item.subject_name}</span>
                      {idx === 0 ? (
                        <Badge variant="destructive">{t('weakFocusBadge')}</Badge>
                      ) : null}
                      <span className="tabular-nums">
                        {t('weakScoreText', { score: item.avg_score, rate: item.score_rate })}
                      </span>
                      <span className="text-muted-foreground">
                        {t('weakGapText', { gap: item.gap })}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty description={t('noWeakSubjects')} />
              )}
            </Card>
          </div>
        </div>
      ) : null}

      <Card
        title={t('compareTrendTitle')}
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <Select
                aria-label={t('selectSubjectAria')}
                placeholder={t('selectSubjectPlaceholder')}
                value={compareSubjectId ?? ''}
                onChange={(e) => setCompareSubjectId(parseSelectNumber(e.target.value))}
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
            <MultiSelectDropdown
              options={students.map((s) => ({ value: String(s.id), label: s.name }))}
              selectedValues={compareStudentIds.map((id) => String(id))}
              onChange={(vals) =>
                setCompareStudentIds(
                  vals.map((v) => Number(v)).filter((n) => Number.isFinite(n)),
                )
              }
              placeholder={t('compareStudentPlaceholder')}
              ariaLabel={t('compareStudentAria')}
              selectAllLabel={t('selectAllButton')}
              clearLabel={t('common:clear')}
              formatSelectedCount={(count) => t('selectedCountSummary', { count })}
            />
          </div>
        }
      >
        {compareError ? <Alert variant="error">{compareError}</Alert> : null}
        {!compareError && compareHasStudents ? (
          <EChart option={compareOption} height={360} />
        ) : null}
        {!compareError && !compareHasStudents && compareLoading ? <LoadingState /> : null}
        {!compareError && !compareHasStudents && !compareLoading ? (
          <Empty description={compareIsEmptyResult ? t('compareEmptyResult') : t('compareEmptyTip')} />
        ) : null}
      </Card>
    </div>
  )
}

export default StudentAnalysis
