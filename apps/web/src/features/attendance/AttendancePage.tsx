import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  Input,
  LoadingState,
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
import { downloadExcel } from '@teacher-desk/shared'
import { useAuthStore } from '@web/app/authStore'
import AttendanceAnalysisDialog from './components/AttendanceAnalysisDialog'
import AttendanceBatchDialog from './components/AttendanceBatchDialog'
import AttendanceDayDialog from './components/AttendanceDayDialog'
import AttendanceFormDialog from './components/AttendanceFormDialog'
import {
  createAttendancesBatch,
  deleteAttendance,
  getClassAttendanceStats,
  listAttendances,
  listClasses,
  listStudents,
} from './api'
import {
  formatYearMonth,
  getCalendarMonthDays,
  getMonthLeadingBlanks,
  getMonthRange,
  isValidMonth,
  shiftMonth,
  summarizeDayAttendances,
  extractDateKey,
} from './calendar'
import { resolveInlineError } from './errorDetail'
import {
  ATTENDANCE_EXPORT_SHEET_NAME,
  attendanceExportFilename,
  buildAttendanceExportRows,
  buildBatchImportPayload,
  dedupeAttendanceImportRows,
  parseAttendanceImportFile,
  type ParsedAttendanceImportRow,
  type SkippedImportRow,
} from './excelSchema'
import {
  buildCalendarQueryParams,
  buildExportListParams,
  buildListQueryParams,
  buildStatsQueryParams,
  isAttendanceStatus,
  normalizeAttendanceListResponse,
  normalizeStudentListResponse,
  statusBadgeVariant,
} from './logic'
import {
  ATTENDANCE_STATUSES,
  type AttendanceFilters,
  type AttendanceRecord,
  type AttendanceStats,
  type AttendanceStatus,
  type AttendanceViewMode,
  type BatchAttendanceResult,
  type ClassItem,
  type StudentItem,
} from './types'

const EMPTY_FILTERS: AttendanceFilters = {
  class_id: null,
  student_id: null,
  status: '',
  start_date: '',
  end_date: '',
}

const EMPTY_STATS: AttendanceStats = {
  total: 0,
  present: 0,
  absent: 0,
  late: 0,
  leave: 0,
  attendance_rate: 0,
}

function normalizeStatsPayload(raw: unknown): AttendanceStats {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...EMPTY_STATS }
  const obj = raw as Record<string, unknown>
  const pick = (key: keyof AttendanceStats): number => {
    const n = Number(obj[key])
    return Number.isFinite(n) ? n : 0
  }
  return {
    total: pick('total'),
    present: pick('present'),
    absent: pick('absent'),
    late: pick('late'),
    leave: pick('leave'),
    attendance_rate: pick('attendance_rate'),
  }
}

export default function AttendancePage() {
  const { t } = useTranslation('attendance')
  const isAdmin = useAuthStore((s) => s.isAdmin)
  const isClassTeacher = useAuthStore((s) => s.isClassTeacher)
  const isTeacher = useAuthStore((s) => s.isTeacher)
  const canManage = isAdmin || isClassTeacher || isTeacher

  const [viewMode, setViewMode] = useState<AttendanceViewMode>('calendar')
  const [calendarMonth, setCalendarMonth] = useState<string>(() => formatYearMonth(new Date()))
  const [filters, setFilters] = useState<AttendanceFilters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [students, setStudents] = useState<StudentItem[]>([])
  const [calendarState, setCalendarState] = useState<{ key: string; items: AttendanceRecord[] }>({
    key: '',
    items: [],
  })
  const [listState, setListState] = useState<{
    key: string
    items: AttendanceRecord[]
    total: number
  } | null>(null)
  const [monthlyStatsState, setMonthlyStatsState] = useState<{ key: string; stats: AttendanceStats }>({
    key: '',
    stats: EMPTY_STATS,
  })
  const [analysisState, setAnalysisState] = useState<{ key: string; items: AttendanceRecord[] }>({
    key: '',
    items: [],
  })
  const [loading, setLoading] = useState(false)
  const [pageError, setPageError] = useState('')
  const [listError, setListError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  const [formOpen, setFormOpen] = useState(false)
  const [formIsEdit, setFormIsEdit] = useState(false)
  const [editingRow, setEditingRow] = useState<AttendanceRecord | null>(null)
  const [batchOpen, setBatchOpen] = useState(false)
  const [dayOpen, setDayOpen] = useState(false)
  const [dayDate, setDayDate] = useState('')
  const [analysisOpen, setAnalysisOpen] = useState(false)

  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [importDedupCount, setImportDedupCount] = useState(0)
  const [importResult, setImportResult] = useState<{
    result: BatchAttendanceResult
    skipped: SkippedImportRow[]
    submittedRows: ParsedAttendanceImportRow[]
    allSkipped: boolean
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const { class_id, student_id, status, start_date, end_date } = filters

  const listParams = useMemo(
    () => buildListQueryParams(filters, page, pageSize),
    [filters, page, pageSize],
  )
  const listQueryKey = JSON.stringify(listParams)

  const calendarParams = useMemo(
    () => buildCalendarQueryParams(calendarMonth, { class_id, student_id, status }),
    [calendarMonth, class_id, student_id, status],
  )
  const calendarQueryKey = JSON.stringify(calendarParams)

  const analysisParams = useMemo(
    () => ({
      page_size: 1000,
      ...(class_id !== null && class_id !== undefined ? { class_id } : {}),
    }),
    [class_id],
  )
  const analysisQueryKey = JSON.stringify(analysisParams)

  const monthlyStatsKey = `${class_id ?? 'all'}|${calendarMonth}`

  // Load classes and students once for filter dropdowns and dialogs.
  useEffect(() => {
    let cancelled = false
    Promise.all([listClasses(), listStudents({ page: 1, page_size: 1000 })])
      .then(([rawClasses, rawStudents]) => {
        if (cancelled) return
        const classList = Array.isArray(rawClasses)
          ? rawClasses.filter((c): c is ClassItem => Boolean(c && typeof c.id === 'number'))
          : []
        setClasses(classList)
        setStudents(normalizeStudentListResponse(rawStudents))
      })
      .catch(() => {
        // Global HTTP interceptor already surfaced a single toast for failures.
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Load records for the active view; calendar pulls the whole month, list pulls current page.
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setPageError('')
    if (viewMode === 'calendar') {
      setListError('')
      listAttendances(calendarParams)
        .then((res) => {
          if (cancelled) return
          setCalendarState({
            key: calendarQueryKey,
            items: normalizeAttendanceListResponse(res).items,
          })
          setPageError('')
          setLoading(false)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          setCalendarState({ key: '', items: [] })
          setPageError(resolveInlineError(err, t('loadListFailed')))
          setLoading(false)
        })
    } else {
      listAttendances(listParams)
        .then((res) => {
          if (cancelled) return
          const normalized = normalizeAttendanceListResponse(res)
          setListState({ key: listQueryKey, items: normalized.items, total: normalized.total })
          setListError('')
          setPageError('')
          setLoading(false)
          // Auto-fallback out-of-range empty pages to the last valid page (e.g. after deleting last row).
          const currentPage = listParams.page ?? 1
          if (normalized.items.length === 0 && normalized.total > 0 && currentPage > 1) {
            setPage(Math.max(1, Math.ceil(normalized.total / listParams.page_size)))
          }
        })
        .catch((err: unknown) => {
          if (cancelled) return
          setListError(resolveInlineError(err, t('loadListFailed')))
          setPageError('')
          setLoading(false)
        })
    }
    return () => {
      cancelled = true
    }
  }, [viewMode, calendarParams, calendarQueryKey, listParams, listQueryKey, refreshKey, t])

  // Monthly class statistics cards: backend stats per selected class and calendar month, independent
  // of viewMode and status/student filters; zeroed when no class is selected (legacy behavior).
  useEffect(() => {
    const key = `${class_id ?? 'all'}|${calendarMonth}`
    if (class_id === null || class_id === undefined || !isValidMonth(calendarMonth)) {
      setMonthlyStatsState({ key, stats: { ...EMPTY_STATS } })
      return
    }
    let cancelled = false
    const { start_date: startDate, end_date: endDate } = getMonthRange(calendarMonth)
    getClassAttendanceStats(class_id, buildStatsQueryParams(startDate, endDate))
      .then((res) => {
        if (cancelled) return
        setMonthlyStatsState({ key, stats: normalizeStatsPayload(res) })
      })
      .catch(() => {
        if (cancelled) return
        setMonthlyStatsState({ key, stats: { ...EMPTY_STATS } })
      })
    return () => {
      cancelled = true
    }
  }, [class_id, calendarMonth, refreshKey])

  // Dedicated dataset for Analysis first 4 tabs: up to latest 1000 records for current class filter,
  // fetched on dialog open and refreshed on class filter or save/import/delete refresh changes.
  useEffect(() => {
    if (!analysisOpen) return
    let cancelled = false
    listAttendances(analysisParams)
      .then((res) => {
        if (cancelled) return
        setAnalysisState({
          key: analysisQueryKey,
          items: normalizeAttendanceListResponse(res).items,
        })
      })
      .catch(() => {
        if (cancelled) return
        setAnalysisState({ key: analysisQueryKey, items: [] })
      })
    return () => {
      cancelled = true
    }
  }, [analysisOpen, analysisParams, analysisQueryKey, refreshKey])

  const classNameMap = useMemo(() => {
    const map: Record<number, string> = {}
    for (const c of classes) map[c.id] = c.name
    return map
  }, [classes])

  const studentNameMap = useMemo(() => {
    const map: Record<number, string> = {}
    for (const s of students) map[s.id] = s.name
    return map
  }, [students])

  const statusLabels: Record<AttendanceStatus, string> = {
    present: t('statusPresent'),
    absent: t('statusAbsent'),
    late: t('statusLate'),
    leave: t('statusLeave'),
  }

  const monthDays = useMemo(() => getCalendarMonthDays(calendarMonth), [calendarMonth])
  const leadingBlanks = useMemo(() => getMonthLeadingBlanks(calendarMonth), [calendarMonth])
  const monthStats = monthlyStatsState.key === monthlyStatsKey ? monthlyStatsState.stats : EMPTY_STATS

  const calendarRecords = useMemo(
    () => (calendarState.key === calendarQueryKey ? calendarState.items : []),
    [calendarState, calendarQueryKey],
  )
  const analysisRecords = useMemo(
    () => (analysisState.key === analysisQueryKey ? analysisState.items : []),
    [analysisState, analysisQueryKey],
  )

  const listReady = listState !== null && listState.key === listQueryKey
  const listItems = listReady ? listState.items : []

  const studentFilterOptions = useMemo(
    () => (class_id === null ? students : students.filter((s) => s.class_id === class_id)),
    [students, class_id],
  )
  const studentSelectValue =
    student_id !== null && studentFilterOptions.some((s) => s.id === student_id)
      ? String(student_id)
      : ''

  const { mappedRowErrors, globalErrors } = useMemo(() => {
    const rowErrs: Array<{ key: string; text: string }> = []
    const globErrs: Array<{ key: string; text: string }> = []
    if (importResult) {
      importResult.result.errors.forEach((line, idx) => {
        const match = /^第(\d+)行[:：]\s*(.*)$/.exec(line)
        const n = match ? Number(match[1]) : NaN
        const target = Number.isInteger(n) && n >= 1 ? importResult.submittedRows[n - 1] : undefined
        if (match && target) {
          rowErrs.push({
            key: `row-err-${idx}`,
            text: t('importBackendRowError', {
              row: target.row,
              studentNo: target.student_no,
              message: match[2],
            }),
          })
        } else {
          globErrs.push({ key: `glob-err-${idx}`, text: line })
        }
      })
    }
    return { mappedRowErrors: rowErrs, globalErrors: globErrs }
  }, [importResult, t])

  const refreshCurrentView = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  const updateFilters = (patch: Partial<AttendanceFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }))
    setPage(1)
    setPageError('')
  }

  const handleResetFilters = () => {
    setFilters(EMPTY_FILTERS)
    setPage(1)
    setPageError('')
  }

  const handleSwitchView = (mode: AttendanceViewMode) => {
    setViewMode(mode)
    setPage(1)
    setPageError('')
  }

  const handleDayClick = (dateKey: string) => {
    if (!canManage) return
    if (!filters.class_id) {
      toast.warning(t('selectClassFirst'))
      return
    }
    setDayDate(dateKey)
    setDayOpen(true)
  }

  const handleOpenCreate = () => {
    setFormIsEdit(false)
    setEditingRow(null)
    setFormOpen(true)
  }

  const handleOpenEdit = (record: AttendanceRecord) => {
    setFormIsEdit(true)
    setEditingRow(record)
    setFormOpen(true)
  }

  const handleDelete = async (record: AttendanceRecord) => {
    const confirmed = await confirmDialog({
      title: t('common:info'),
      message: t('deleteConfirmMessage'),
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    setPageError('')
    try {
      await deleteAttendance(record.id)
      toast.success(t('common:deleteSuccess'))
      setRefreshKey((k) => k + 1)
    } catch (err) {
      setPageError(resolveInlineError(err, t('deleteFailed')))
    }
  }

  const handleExport = async () => {
    setExporting(true)
    setPageError('')
    try {
      const res = await listAttendances(buildExportListParams(filters.class_id))
      const items = normalizeAttendanceListResponse(res).items
      if (items.length === 0) {
        toast.warning(t('exportEmptyWarning'))
        return
      }
      downloadExcel(
        buildAttendanceExportRows(items, classes),
        attendanceExportFilename(),
        ATTENDANCE_EXPORT_SHEET_NAME,
      )
      toast.success(t('exportSuccessCount', { count: items.length }))
    } catch (err) {
      setPageError(resolveInlineError(err, t('exportFailed')))
    } finally {
      setExporting(false)
    }
  }

  const handleImportChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    input.value = ''
    if (!file || !canManage) return

    setPageError('')
    setImportResult(null)
    setImportDedupCount(0)

    if (!filters.class_id) {
      toast.warning(t('selectClassFirst'))
      return
    }

    let parsed
    try {
      setImporting(true)
      parsed = await parseAttendanceImportFile(file, {
        classId: filters.class_id,
        students,
      })
    } catch {
      setImporting(false)
      setPageError(t('importParseFailed'))
      return
    }

    if (parsed.missingHeaders.length > 0) {
      const message = t('importMissingHeaders', { headers: parsed.missingHeaders.join(', ') })
      setImporting(false)
      setPageError(message)
      toast.warning(message)
      return
    }

    if (parsed.rows.length === 0) {
      setImporting(false)
      if (parsed.skipped.length > 0) {
        // Do not POST, but show every skipped physical row and reason inline.
        setImportResult({
          result: { success: 0, failed: 0, errors: [] },
          skipped: parsed.skipped,
          submittedRows: [],
          allSkipped: true,
        })
        return
      }
      const message = t('noValidImportRows')
      setPageError(message)
      toast.warning(message)
      return
    }

    // Merge duplicate (student_no, date) rows in-batch (last row wins) before POST.
    const { rows: submittedRows, mergedCount } = dedupeAttendanceImportRows(parsed.rows)

    try {
      const result = await createAttendancesBatch(
        buildBatchImportPayload(submittedRows, filters.class_id),
      )
      const success = Number(result.success ?? 0)
      const failed = Number(result.failed ?? 0)
      const errors = Array.isArray(result.errors) ? result.errors : []
      const skipped = parsed.skipped
      const normalizedResult: BatchAttendanceResult = { ...result, errors }

      setImportDedupCount(mergedCount)
      setImportResult({
        result: normalizedResult,
        skipped,
        submittedRows,
        allSkipped: false,
      })
      if (failed === 0 && skipped.length === 0 && success > 0) {
        toast.success(t('importSuccessCount', { count: success }))
      } else {
        toast.warning(
          t('importPartialWarning', { success, failed: failed + skipped.length }),
        )
      }
      if (success > 0) {
        setRefreshKey((k) => k + 1)
      }
    } catch (err) {
      setImportDedupCount(0)
      setPageError(resolveInlineError(err, t('importFailed')))
    } finally {
      setImporting(false)
    }
  }

  const weekdayHeaders = [
    t('weekdayMon'),
    t('weekdayTue'),
    t('weekdayWed'),
    t('weekdayThu'),
    t('weekdayFri'),
    t('weekdaySat'),
    t('weekdaySun'),
  ]

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageDescription')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={viewMode === 'calendar' ? 'default' : 'outline'}
              aria-pressed={viewMode === 'calendar'}
              onClick={() => handleSwitchView('calendar')}
            >
              {t('calendarView')}
            </Button>
            <Button
              type="button"
              variant={viewMode === 'list' ? 'default' : 'outline'}
              aria-pressed={viewMode === 'list'}
              onClick={() => handleSwitchView('list')}
            >
              {t('listView')}
            </Button>
            {canManage ? (
              <>
                <Button type="button" onClick={handleOpenCreate}>
                  {t('createAttendance')}
                </Button>
                <Button type="button" variant="outline" onClick={() => setBatchOpen(true)}>
                  {t('batchButton')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  loading={importing}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t('importExcelButton')}
                </Button>
                <Button type="button" variant="outline" onClick={() => setAnalysisOpen(true)}>
                  {t('analysisButton')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  loading={exporting}
                  onClick={() => void handleExport()}
                >
                  {t('exportButton')}
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      {canManage ? (
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx"
          className="sr-only"
          aria-label={t('importFileAria')}
          onChange={(e) => {
            void handleImportChange(e)
          }}
        />
      ) : null}

      {!canManage ? <Alert variant="info">{t('permissionNotice')}</Alert> : null}
      {pageError ? <Alert variant="error">{pageError}</Alert> : null}

      {importResult ? (
        <Alert
          variant={
            !importResult.allSkipped &&
            importResult.result.failed === 0 &&
            importResult.skipped.length === 0 &&
            importResult.result.errors.length === 0
              ? 'success'
              : 'warning'
          }
          title={
            importResult.allSkipped
              ? t('noValidImportRows')
              : t('importResultTitle', {
                  success: importResult.result.success,
                  failed: importResult.result.failed,
                  skipped: importResult.skipped.length,
                })
          }
        >
          {mappedRowErrors.length > 0 ? (
            <ul className="list-disc pl-5">
              {mappedRowErrors.map((item) => (
                <li key={item.key}>{item.text}</li>
              ))}
            </ul>
          ) : null}
          {globalErrors.length > 0 ? (
            <ul className="list-disc pl-5">
              {globalErrors.map((item) => (
                <li key={item.key}>{item.text}</li>
              ))}
            </ul>
          ) : null}
          {importResult.skipped.length > 0 ? (
            <ul className="list-disc pl-5">
              {importResult.skipped.map((item) => (
                <li key={`skip-${item.row}`}>{t(item.reasonKey, { row: item.row })}</li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}

      {importDedupCount > 0 ? (
        <Alert variant="info">{t('importDedupMergedNotice', { count: importDedupCount })}</Alert>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <Select
              aria-label={t('classFilterLabel')}
              placeholder={t('allClasses')}
              value={filters.class_id === null ? '' : String(filters.class_id)}
              onChange={(e) =>
                updateFilters({
                  class_id: e.target.value ? Number(e.target.value) : null,
                  student_id: null,
                })
              }
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-40">
            <Select
              aria-label={t('studentFilterLabel')}
              placeholder={t('allStudents')}
              value={studentSelectValue}
              onChange={(e) =>
                updateFilters({ student_id: e.target.value ? Number(e.target.value) : null })
              }
            >
              {studentFilterOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-40">
            <Select
              aria-label={t('statusFilterLabel')}
              placeholder={t('allStatuses')}
              value={filters.status}
              onChange={(e) => {
                const raw = e.target.value
                updateFilters({ status: isAttendanceStatus(raw) ? raw : '' })
              }}
            >
              {ATTENDANCE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {statusLabels[s]}
                </option>
              ))}
            </Select>
          </div>

          {viewMode === 'calendar' ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-40">
                <Input
                  type="month"
                  aria-label={t('monthFilterLabel')}
                  value={calendarMonth}
                  onChange={(e) => {
                    if (isValidMonth(e.target.value)) {
                      setCalendarMonth(e.target.value)
                      setPageError('')
                    }
                  }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCalendarMonth((m) => shiftMonth(m, -1))
                  setPageError('')
                }}
              >
                {t('prevMonth')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCalendarMonth((m) => shiftMonth(m, 1))
                  setPageError('')
                }}
              >
                {t('nextMonth')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCalendarMonth(formatYearMonth(new Date()))
                  setPageError('')
                }}
              >
                {t('backToCurrentMonth')}
              </Button>
            </div>
          ) : (
            <>
              <div className="w-40">
                <Input
                  type="date"
                  aria-label={t('startDateLabel')}
                  value={filters.start_date}
                  onChange={(e) => updateFilters({ start_date: e.target.value })}
                />
              </div>
              <div className="w-40">
                <Input
                  type="date"
                  aria-label={t('endDateLabel')}
                  value={filters.end_date}
                  onChange={(e) => updateFilters({ end_date: e.target.value })}
                />
              </div>
            </>
          )}

          <Button type="button" variant="outline" onClick={handleResetFilters}>
            {t('common:reset')}
          </Button>
        </div>
      </Card>

      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t('monthlyClassStatsScope')}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Card title={t('statTotal')}>
            <div className="text-2xl font-semibold text-foreground">{monthStats.total}</div>
          </Card>
          <Card title={t('statPresent')}>
            <div className="text-2xl font-semibold text-green-700">{monthStats.present}</div>
          </Card>
          <Card title={t('statAbsent')}>
            <div className="text-2xl font-semibold text-red-700">{monthStats.absent}</div>
          </Card>
          <Card title={t('statAttendanceRate')}>
            <div className="text-2xl font-semibold text-primary">{monthStats.attendance_rate}%</div>
          </Card>
          <Card title={t('statLate')}>
            <div className="text-2xl font-semibold text-amber-700">{monthStats.late}</div>
          </Card>
          <Card title={t('statLeave')}>
            <div className="text-2xl font-semibold text-muted-foreground">{monthStats.leave}</div>
          </Card>
        </div>
      </div>

      {viewMode === 'calendar' ? (
        <Card noPadding className="p-4">
          <div className="grid grid-cols-7 gap-2">
            {weekdayHeaders.map((label) => (
              <div key={label} className="py-2 text-center text-xs font-medium text-muted-foreground">
                {label}
              </div>
            ))}
            {Array.from({ length: leadingBlanks }, (_, i) => (
              <div key={`blank-${i}`} className="min-h-24 rounded-md bg-muted/20" aria-hidden="true" />
            ))}
            {monthDays.map((cell) => {
              const summary = summarizeDayAttendances(calendarRecords, cell.date, filters.class_id)
              return (
                <button
                  key={cell.date}
                  type="button"
                  aria-label={t('dayAriaLabel', { date: cell.date })}
                  onClick={() => handleDayClick(cell.date)}
                  className="min-h-24 rounded-md border border-border bg-card p-2 text-left align-top transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="text-sm font-medium text-foreground">{cell.day}</div>
                  {summary ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {summary.present > 0 ? (
                        <Badge variant="success">{t('presentCountShort', { count: summary.present })}</Badge>
                      ) : null}
                      {summary.absent > 0 ? (
                        <Badge variant="destructive">{t('absentCountShort', { count: summary.absent })}</Badge>
                      ) : null}
                      {summary.late > 0 ? (
                        <Badge variant="warning">{t('lateCountShort', { count: summary.late })}</Badge>
                      ) : null}
                      {summary.leave > 0 ? (
                        <Badge variant="secondary">{t('leaveCountShort', { count: summary.leave })}</Badge>
                      ) : null}
                    </div>
                  ) : null}
                </button>
              )
            })}
          </div>
        </Card>
      ) : (
        <Card noPadding>
          {!listReady && loading ? <LoadingState /> : null}
          {listError && !loading ? (
            <div className="space-y-3 p-4">
              <Alert variant="error">{listError}</Alert>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setListError('')
                  refreshCurrentView()
                }}
              >
                {t('common:retry')}
              </Button>
            </div>
          ) : null}
          {listReady && !listError ? (
            <>
              {listItems.length === 0 ? (
                <Empty description={t('emptyList')} />
              ) : (
                <Table>
                  <THead>
                    <TR>
                      <TH>{t('tableStudentName')}</TH>
                      <TH>{t('tableClass')}</TH>
                      <TH>{t('tableDate')}</TH>
                      <TH>{t('common:status')}</TH>
                      <TH>{t('tableRemark')}</TH>
                      {canManage ? <TH>{t('common:actions')}</TH> : null}
                    </TR>
                  </THead>
                  <TBody>
                    {listItems.map((record) => {
                      const label = isAttendanceStatus(record.status)
                        ? statusLabels[record.status]
                        : record.status
                      return (
                        <TR key={record.id}>
                          <TD>{record.student_name || studentNameMap[record.student_id] || ''}</TD>
                          <TD>{record.class_name || classNameMap[record.class_id] || ''}</TD>
                          <TD>{extractDateKey(record.date)}</TD>
                          <TD>
                            <Badge variant={statusBadgeVariant(record.status)}>{label}</Badge>
                          </TD>
                          <TD>{record.remark || ''}</TD>
                          {canManage ? (
                            <TD>
                              <div className="flex items-center gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleOpenEdit(record)}
                                >
                                  {t('common:edit')}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handleDelete(record)}
                                >
                                  {t('common:delete')}
                                </Button>
                              </div>
                            </TD>
                          ) : null}
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              )}
              {listState && listState.total > 0 ? (
                <div className="border-t border-border px-4 py-3">
                  <Pagination
                    page={page}
                    pageSize={pageSize}
                    total={listState.total}
                    onPageChange={(nextPage) => setPage(nextPage)}
                    onPageSizeChange={(size) => {
                      setPageSize(size)
                      setPage(1)
                    }}
                  />
                </div>
              ) : null}
            </>
          ) : null}
        </Card>
      )}

      <AttendanceFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        isEdit={formIsEdit}
        editingRow={editingRow}
        students={students}
        classes={classes}
        defaultClassId={filters.class_id}
        onSaved={refreshCurrentView}
      />
      <AttendanceBatchDialog
        open={batchOpen}
        onOpenChange={setBatchOpen}
        classes={classes}
        students={students}
        initialClassId={filters.class_id}
        onSaved={refreshCurrentView}
      />
      <AttendanceDayDialog
        open={dayOpen}
        onOpenChange={setDayOpen}
        date={dayDate || `${calendarMonth}-01`}
        classId={filters.class_id}
        students={students}
        attendances={calendarRecords}
        onSaved={refreshCurrentView}
      />
      <AttendanceAnalysisDialog
        open={analysisOpen}
        onOpenChange={setAnalysisOpen}
        attendances={analysisRecords}
        classes={classes}
        students={students}
        defaultClassId={filters.class_id}
      />
    </div>
  )
}
