import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  EChart,
  Empty,
  FormField,
  Input,
  Select,
  Table,
  Tabs,
  TBody,
  TD,
  TH,
  THead,
  TR,
  alertDialog,
} from '@teacher-desk/ui'
import { getClassAttendanceStats, getStudentAttendanceStats } from '../api'
import { calculateAttendanceAnalysis } from '../analysis'
import { buildClassComparisonOption, buildStatusPieOption, buildTrendOption } from '../chartOptions'
import { resolveInlineError } from '../errorDetail'
import { buildStatsQueryParams } from '../logic'
import type {
  AbnormalStudentStat,
  AttendanceRecord,
  AttendanceStats,
  ClassItem,
  StudentItem,
} from '../types'

export interface AttendanceAnalysisDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  attendances: AttendanceRecord[]
  classes?: ClassItem[]
  students?: StudentItem[]
  defaultClassId?: number | null
}

interface StatsScopeMeta {
  target: string
  range: string
}

export function AttendanceAnalysisDialog({
  open,
  onOpenChange,
  attendances,
  classes,
  students,
  defaultClassId,
}: AttendanceAnalysisDialogProps) {
  const { t } = useTranslation('attendance')
  const [activeTab, setActiveTab] = useState('statistics')
  const [wasOpen, setWasOpen] = useState(open)

  const [classStatsClassId, setClassStatsClassId] = useState<number | null>(
    defaultClassId ?? null,
  )
  const [classStatsStart, setClassStatsStart] = useState('')
  const [classStatsEnd, setClassStatsEnd] = useState('')
  const [classStats, setClassStats] = useState<AttendanceStats | null>(null)
  const [classStatsError, setClassStatsError] = useState('')
  const [classStatsMeta, setClassStatsMeta] = useState<StatsScopeMeta | null>(null)
  const [classStatsLoading, setClassStatsLoading] = useState(false)
  const classStatsReqRef = useRef(0)

  const [studentStatsStudentId, setStudentStatsStudentId] = useState<number | null>(null)
  const [studentStatsStart, setStudentStatsStart] = useState('')
  const [studentStatsEnd, setStudentStatsEnd] = useState('')
  const [studentStats, setStudentStats] = useState<AttendanceStats | null>(null)
  const [studentStatsError, setStudentStatsError] = useState('')
  const [studentStatsMeta, setStudentStatsMeta] = useState<StatsScopeMeta | null>(null)
  const [studentStatsLoading, setStudentStatsLoading] = useState(false)
  const studentStatsReqRef = useRef(0)

  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setActiveTab('statistics')
      setClassStatsClassId(defaultClassId ?? null)
      setClassStatsStart('')
      setClassStatsEnd('')
      setClassStats(null)
      setClassStatsError('')
      setClassStatsMeta(null)
      setClassStatsLoading(false)
      setStudentStatsStudentId(null)
      setStudentStatsStart('')
      setStudentStatsEnd('')
      setStudentStats(null)
      setStudentStatsError('')
      setStudentStatsMeta(null)
      setStudentStatsLoading(false)
      classStatsReqRef.current += 1
      studentStatsReqRef.current += 1
    }
  }

  const records = useMemo(() => attendances ?? [], [attendances])
  const hasRecords = records.length > 0

  const classNameMap = useMemo(() => {
    const map: Record<number, string> = {}
    for (const c of classes ?? []) map[c.id] = c.name
    return map
  }, [classes])

  const statusLabels = useMemo(
    () => ({
      present: t('statusPresent'),
      absent: t('statusAbsent'),
      late: t('statusLate'),
      leave: t('statusLeave'),
    }),
    [t],
  )

  const pieOption = useMemo(
    () => buildStatusPieOption(records, { title: t('chartStatusPieTitle'), statuses: statusLabels }),
    [records, statusLabels, t],
  )

  const barOption = useMemo(
    () =>
      buildClassComparisonOption(records, {
        title: t('chartClassCompareTitle'),
        unknownClass: t('unknownClass'),
        classNames: classNameMap,
      }),
    [records, classNameMap, t],
  )

  const trendOption = useMemo(
    () =>
      buildTrendOption(records, {
        title: t('chartTrendTitle'),
        presentRate: t('legendPresentRate'),
        absentCount: t('legendAbsentCount'),
        unknownDate: t('unknownDate'),
      }),
    [records, t],
  )

  const analysis = useMemo(
    () => calculateAttendanceAnalysis(records, t('unknownStudent')),
    [records, t],
  )

  const openStudentDetail = (stat: AbnormalStudentStat) => {
    void alertDialog({
      title: t('studentDetailTitle'),
      confirmText: t('common:confirm'),
      message: (
        <div className="space-y-1">
          <p>{t('detailStudentName', { name: stat.student_name })}</p>
          <p>{t('detailAbsentCount', { count: stat.absent_count })}</p>
          <p>{t('detailLateCount', { count: stat.late_count })}</p>
          <p>{t('detailLeaveCount', { count: stat.leave_count })}</p>
        </div>
      ),
    }).catch(() => undefined)
  }

  const clearClassStatsResult = () => {
    classStatsReqRef.current += 1
    setClassStats(null)
    setClassStatsError('')
    setClassStatsMeta(null)
    setClassStatsLoading(false)
  }

  const clearStudentStatsResult = () => {
    studentStatsReqRef.current += 1
    setStudentStats(null)
    setStudentStatsError('')
    setStudentStatsMeta(null)
    setStudentStatsLoading(false)
  }

  const buildRangeLabel = (start: string, end: string): string =>
    start || end ? `${start || '-'} ~ ${end || '-'}` : t('statsRangeAll')

  const queryClassStats = async () => {
    const reqId = ++classStatsReqRef.current
    const requestedId = classStatsClassId
    const start = classStatsStart
    const end = classStatsEnd
    setClassStatsError('')
    setClassStats(null)
    setClassStatsMeta(null)
    if (requestedId === null) {
      setClassStatsError(t('classRequired'))
      return
    }
    setClassStatsLoading(true)
    try {
      const stats = await getClassAttendanceStats(
        requestedId,
        buildStatsQueryParams(start, end),
      )
      if (reqId !== classStatsReqRef.current) return
      setClassStats(stats)
      setClassStatsMeta({
        target: classNameMap[requestedId] ?? String(requestedId),
        range: buildRangeLabel(start, end),
      })
    } catch (err) {
      if (reqId !== classStatsReqRef.current) return
      setClassStats(null)
      setClassStatsMeta(null)
      setClassStatsError(resolveInlineError(err, t('loadListFailed')))
    } finally {
      if (reqId === classStatsReqRef.current) setClassStatsLoading(false)
    }
  }

  const queryStudentStats = async () => {
    const reqId = ++studentStatsReqRef.current
    const requestedId = studentStatsStudentId
    const start = studentStatsStart
    const end = studentStatsEnd
    setStudentStatsError('')
    setStudentStats(null)
    setStudentStatsMeta(null)
    if (requestedId === null) {
      setStudentStatsError(t('studentRequired'))
      return
    }
    setStudentStatsLoading(true)
    try {
      const stats = await getStudentAttendanceStats(
        requestedId,
        buildStatsQueryParams(start, end),
      )
      if (reqId !== studentStatsReqRef.current) return
      setStudentStats(stats)
      const name = (students ?? []).find((s) => s.id === requestedId)?.name
      setStudentStatsMeta({
        target: name || String(requestedId),
        range: buildRangeLabel(start, end),
      })
    } catch (err) {
      if (reqId !== studentStatsReqRef.current) return
      setStudentStats(null)
      setStudentStatsMeta(null)
      setStudentStatsError(resolveInlineError(err, t('loadListFailed')))
    } finally {
      if (reqId === studentStatsReqRef.current) setStudentStatsLoading(false)
    }
  }

  const renderStatsResult = (stats: AttendanceStats, meta: StatsScopeMeta | null) => (
    <div className="mt-4 space-y-2">
      {meta ? (
        <p className="text-sm font-medium text-foreground">
          {t('statsResultScope', { target: meta.target, range: meta.range })}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-border p-3">
          <div className="text-xs text-muted-foreground">{t('statsAttendanceRateLabel')}</div>
          <div className="text-lg font-semibold text-foreground">
            <span>{stats.attendance_rate}</span>%
          </div>
        </div>
        <div className="rounded-md border border-border p-3">
          <div className="text-xs text-muted-foreground">{t('statsTotalLabel')}</div>
          <div className="text-lg font-semibold text-foreground">
            <span>{stats.total}</span>
          </div>
        </div>
        <div className="rounded-md border border-border p-3">
          <div className="text-xs text-muted-foreground">{t('statusPresent')}</div>
          <div className="text-lg font-semibold text-foreground">
            <span>{stats.present}</span>
          </div>
        </div>
        <div className="rounded-md border border-border p-3">
          <div className="text-xs text-muted-foreground">{t('statusAbsent')}</div>
          <div className="text-lg font-semibold text-foreground">
            <span>{stats.absent}</span>
          </div>
        </div>
        <div className="rounded-md border border-border p-3">
          <div className="text-xs text-muted-foreground">{t('statusLate')}</div>
          <div className="text-lg font-semibold text-foreground">
            <span>{stats.late}</span>
          </div>
        </div>
        <div className="rounded-md border border-border p-3">
          <div className="text-xs text-muted-foreground">{t('statusLeave')}</div>
          <div className="text-lg font-semibold text-foreground">
            <span>{stats.leave}</span>
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('analysisTitle')}
      className="max-w-5xl"
      footer={
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          {t('common:close')}
        </Button>
      }
    >
      {['statistics', 'abnormal', 'comparison', 'trend'].includes(activeTab) && (
        <p className="mb-3 text-sm text-muted-foreground">{t('analysisDatasetScope')}</p>
      )}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        items={[
          {
            value: 'statistics',
            label: t('tabStatistics'),
            content: (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-md border border-border p-3">
                    <div className="text-xs text-muted-foreground">{t('metricAttendanceRate')}</div>
                    <div className="text-xl font-semibold text-foreground">{analysis.attendanceRate}%</div>
                  </div>
                  <div className="rounded-md border border-border p-3">
                    <div className="text-xs text-muted-foreground">{t('metricAbnormalStudents')}</div>
                    <div className="text-xl font-semibold text-foreground">{analysis.abnormalCount}</div>
                  </div>
                  <div className="rounded-md border border-border p-3">
                    <div className="text-xs text-muted-foreground">{t('metricConsecutiveAbsent')}</div>
                    <div className="text-xl font-semibold text-foreground">{analysis.consecutiveAbsent}</div>
                  </div>
                </div>
                {hasRecords ? (
                  <EChart option={pieOption} height={320} />
                ) : (
                  <Empty description={t('noChartData')} />
                )}
              </div>
            ),
          },
          {
            value: 'abnormal',
            label: t('tabAbnormal'),
            content: (
              <div className="space-y-4">
                {analysis.abnormalStudents.length === 0 ? (
                  <Empty description={t('noAbnormalRecords')} />
                ) : (
                  <>
                    <p className="text-sm font-medium text-foreground">
                      {t('abnormalFoundCount', { count: analysis.abnormalCount })}
                    </p>
                    <Table>
                      <THead>
                        <TR>
                          <TH>{t('tableStudentName')}</TH>
                          <TH>{t('absentCountHeader')}</TH>
                          <TH>{t('lateCountHeader')}</TH>
                          <TH>{t('leaveCountHeader')}</TH>
                          <TH>{t('common:actions')}</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {analysis.abnormalStudents.map((s) => (
                          <TR key={s.student_id ?? s.student_name}>
                            <TD>{s.student_name}</TD>
                            <TD>{s.absent_count}</TD>
                            <TD>{s.late_count}</TD>
                            <TD>{s.leave_count}</TD>
                            <TD>
                              <Button
                                type="button"
                                variant="link"
                                size="sm"
                                onClick={() => openStudentDetail(s)}
                              >
                                {t('viewStudentDetail')}
                              </Button>
                            </TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </>
                )}
              </div>
            ),
          },
          {
            value: 'comparison',
            label: t('tabComparison'),
            content: hasRecords ? (
              <EChart option={barOption} height={340} />
            ) : (
              <Empty description={t('noChartData')} />
            ),
          },
          {
            value: 'trend',
            label: t('tabTrend'),
            content: hasRecords ? (
              <EChart option={trendOption} height={340} />
            ) : (
              <Empty description={t('noChartData')} />
            ),
          },
          {
            value: 'classStats',
            label: t('tabClassStats'),
            content: (
              <div>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-4">
                  <FormField label={t('statsClassLabel')}>
                    <Select
                      placeholder={t('emptySelectOption')}
                      value={classStatsClassId === null ? '' : String(classStatsClassId)}
                      onChange={(e) => {
                        setClassStatsClassId(e.target.value ? Number(e.target.value) : null)
                        clearClassStatsResult()
                      }}
                    >
                      {(classes ?? []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField label={t('classStatsStartLabel')}>
                    <Input
                      type="date"
                      value={classStatsStart}
                      onChange={(e) => {
                        setClassStatsStart(e.target.value)
                        clearClassStatsResult()
                      }}
                    />
                  </FormField>
                  <FormField label={t('classStatsEndLabel')}>
                    <Input
                      type="date"
                      value={classStatsEnd}
                      onChange={(e) => {
                        setClassStatsEnd(e.target.value)
                        clearClassStatsResult()
                      }}
                    />
                  </FormField>
                  <Button
                    type="button"
                    onClick={() => void queryClassStats()}
                    loading={classStatsLoading}
                  >
                    {t('queryClassStats')}
                  </Button>
                </div>
                {classStatsError ? (
                  <div className="mt-4">
                    <Alert variant="error">{classStatsError}</Alert>
                  </div>
                ) : null}
                {classStats && !classStatsError ? (
                  classStats.total > 0 ? (
                    renderStatsResult(classStats, classStatsMeta)
                  ) : (
                    <Empty description={t('noStatsData')} />
                  )
                ) : null}
              </div>
            ),
          },
          {
            value: 'studentStats',
            label: t('tabStudentStats'),
            content: (
              <div>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-4">
                  <FormField label={t('statsStudentLabel')}>
                    <Select
                      placeholder={t('emptySelectOption')}
                      value={studentStatsStudentId === null ? '' : String(studentStatsStudentId)}
                      onChange={(e) => {
                        setStudentStatsStudentId(e.target.value ? Number(e.target.value) : null)
                        clearStudentStatsResult()
                      }}
                    >
                      {(students ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField label={t('studentStatsStartLabel')}>
                    <Input
                      type="date"
                      value={studentStatsStart}
                      onChange={(e) => {
                        setStudentStatsStart(e.target.value)
                        clearStudentStatsResult()
                      }}
                    />
                  </FormField>
                  <FormField label={t('studentStatsEndLabel')}>
                    <Input
                      type="date"
                      value={studentStatsEnd}
                      onChange={(e) => {
                        setStudentStatsEnd(e.target.value)
                        clearStudentStatsResult()
                      }}
                    />
                  </FormField>
                  <Button
                    type="button"
                    onClick={() => void queryStudentStats()}
                    loading={studentStatsLoading}
                  >
                    {t('queryStudentStats')}
                  </Button>
                </div>
                {studentStatsError ? (
                  <div className="mt-4">
                    <Alert variant="error">{studentStatsError}</Alert>
                  </div>
                ) : null}
                {studentStats && !studentStatsError ? (
                  studentStats.total > 0 ? (
                    renderStatsResult(studentStats, studentStatsMeta)
                  ) : (
                    <Empty description={t('noStatsData')} />
                  )
                ) : null}
              </div>
            ),
          },
        ]}
      />
    </Dialog>
  )
}

export default AttendanceAnalysisDialog
