import { useEffect, useMemo, useRef, useState } from 'react'
import type React from 'react'
import { useTranslation } from 'react-i18next'
import { downloadExcel } from '@teacher-desk/shared'
import {
  Alert,
  Button,
  Card,
  LoadingState,
  PageHeader,
  Select,
  toast,
  confirmDialog,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import {
  clearSeatingChart,
  getSeatingChart,
  getSeatingDates,
  listClasses,
  listStudents,
  saveSeatingChart,
} from './api'
import type {
  ClassItem,
  DragSource,
  DropTarget,
  SeatMatrixState,
  SeatingStudent,
} from './types'
import {
  COLUMN_OPTIONS,
  DEFAULT_COLUMNS,
  DEFAULT_ROWS,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  MIN_ROWS,
  ROW_OPTIONS,
  applySeatDrop,
  buildSaveStudents,
  buildSeatMatrixState,
  isValidColumnCount,
  isValidRowCount,
  randomizeSeating,
  resizeSeatMatrix,
  seatAt,
} from './seatMatrix'
import {
  SEATING_SHEET_NAME,
  buildSeatingExportFilename,
  buildSeatingExportRows,
  parseSeatingAoa,
  readSeatingExcelAoa,
} from './excelSchema'
import { extractHttpStatus, resolveErrorMessage } from './errorDetail'
import SeatGrid from './components/SeatGrid'
import UnseatedPool from './components/UnseatedPool'

const DRAG_MIME = 'text/plain'
const DRAG_POOL_TOKEN = 'pool'
const DRAG_SEAT_TOKEN = 'seat'

function localTodayString(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function normalizeOwnClassId(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

export default function SeatingPage() {
  const { t } = useTranslation('seating')
  const ownClassId = useAuthStore((s) => s.classId)
  const today = useMemo(() => localTodayString(), [])

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [classId, setClassId] = useState<number | null>(null)
  const [matrix, setMatrix] = useState<SeatMatrixState>({
    rowCount: DEFAULT_ROWS,
    columnCount: DEFAULT_COLUMNS,
    seated: [],
    unseated: [],
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [importing, setImporting] = useState(false)

  const [historyDates, setHistoryDates] = useState<string[]>([])
  const [selectedHistoryDate, setSelectedHistoryDate] = useState('')
  const [viewingHistory, setViewingHistory] = useState(false)
  const [historyDate, setHistoryDate] = useState('')
  const [historyRowCount, setHistoryRowCount] = useState(DEFAULT_ROWS)
  const [historyColumnCount, setHistoryColumnCount] = useState(DEFAULT_COLUMNS)
  const [historyRawStudents, setHistoryRawStudents] = useState<SeatingStudent[]>([])

  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [resizeNotice, setResizeNotice] = useState<string | null>(null)
  const [importNotice, setImportNotice] = useState<string[] | null>(null)

  const [dragSource, setDragSource] = useState<DragSource | null>(null)
  const dragSourceRef = useRef<DragSource | null>(null)
  const [dragOverSeat, setDragOverSeat] = useState<string | null>(null)
  const [selectedSource, setSelectedSource] = useState<DragSource | null>(null)
  const [selectedPoolIndex, setSelectedPoolIndex] = useState<number | null>(null)
  const [selectedSeatKey, setSelectedSeatKey] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const classIdRef = useRef<number | null>(null)
  classIdRef.current = classId
  const historyReqRef = useRef(0)

  // Load accessible classes once on mount.
  useEffect(() => {
    let cancelled = false
    async function initClasses() {
      setLoading(true)
      try {
        const data = (await listClasses()) ?? []
        if (cancelled) return
        setClasses(data)
        if (data.length === 0) {
          setClassId(null)
          setLoading(false)
          return
        }
        const own = normalizeOwnClassId(ownClassId)
        const initial = own !== null && data.some((c) => c.id === own) ? own : data[0].id
        setClassId(initial)
      } catch (error) {
        if (cancelled) return
        setClasses([])
        setClassId(null)
        setErrorMessage(resolveErrorMessage(error, t('loadFailed')))
        setLoading(false)
      }
    }
    void initClasses()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Load today's chart and history dates whenever active class changes.
  useEffect(() => {
    if (classId === null) return
    let cancelled = false
    const cid = classId

    async function loadClassData() {
      setLoading(true)
      setErrorMessage(null)
      setResizeNotice(null)
      setImportNotice(null)

      const datesPromise = getSeatingDates(cid)
        .then((dates) => {
          if (!cancelled) setHistoryDates(Array.isArray(dates) ? dates : [])
        })
        .catch(() => {
          if (!cancelled) setHistoryDates([])
        })

      try {
        const data = await getSeatingChart(cid)
        if (cancelled) return
        setMatrix(buildSeatMatrixState(data.students ?? [], data.row_count, data.column_count))
      } catch (error) {
        if (cancelled) return
        if (extractHttpStatus(error) === 404) {
          try {
            const stuRes = await listStudents({ class_id: cid, page_size: 1000 })
            if (cancelled) return
            const unseated = (stuRes?.data ?? []).map((s) => ({
              student_id: s.id,
              student_name: s.name,
            }))
            setMatrix((prev) => ({ ...prev, seated: [], unseated }))
          } catch (stuError) {
            if (cancelled) return
            setMatrix((prev) => ({ ...prev, seated: [], unseated: [] }))
            setErrorMessage(resolveErrorMessage(stuError, t('loadFailed')))
          }
        } else {
          setMatrix((prev) => ({ ...prev, seated: [], unseated: [] }))
          setErrorMessage(resolveErrorMessage(error, t('loadFailed')))
        }
      } finally {
        await datesPromise
        if (!cancelled) setLoading(false)
      }
    }

    void loadClassData()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId])

  const historyMatrix = useMemo(
    () =>
      buildSeatMatrixState(
        historyRawStudents,
        historyRowCount,
        historyColumnCount,
      ),
    [historyRawStudents, historyRowCount, historyColumnCount],
  )

  const displayRowCount = viewingHistory ? historyMatrix.rowCount : matrix.rowCount
  const displayColumnCount = viewingHistory ? historyMatrix.columnCount : matrix.columnCount
  const displaySeated = viewingHistory ? historyMatrix.seated : matrix.seated
  const displayUnseated = viewingHistory ? historyMatrix.unseated : matrix.unseated

  const totalStudentCount = matrix.seated.length + matrix.unseated.length
  const canRandom = !viewingHistory && totalStudentCount > 0
  const canImport = !viewingHistory && totalStudentCount === 0 && classId !== null

  const clearDragState = () => {
    dragSourceRef.current = null
    setDragSource(null)
    setDragOverSeat(null)
  }

  const clearSelection = () => {
    setSelectedSource(null)
    setSelectedPoolIndex(null)
    setSelectedSeatKey(null)
  }

  const handleClassChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const next = Number(event.target.value)
    if (!Number.isFinite(next) || next <= 0 || next === classId) return
    historyReqRef.current += 1
    setSelectedHistoryDate('')
    setViewingHistory(false)
    setHistoryDate('')
    clearSelection()
    clearDragState()
    setClassId(next)
  }

  const handleRowCountChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    if (viewingHistory) return
    const parsed = Number(event.target.value)
    if (!isValidRowCount(parsed)) {
      event.currentTarget.value = String(matrix.rowCount)
      toast.warning(t('invalidRowRange', { min: MIN_ROWS, max: MAX_ROWS }))
      return
    }
    applyResize(parsed, matrix.columnCount)
  }

  const handleColumnCountChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    if (viewingHistory) return
    const parsed = Number(event.target.value)
    if (!isValidColumnCount(parsed)) {
      event.currentTarget.value = String(matrix.columnCount)
      toast.warning(t('invalidColumnRange', { min: MIN_COLUMNS, max: MAX_COLUMNS }))
      return
    }
    applyResize(matrix.rowCount, parsed)
  }

  const applyResize = (nextRows: number, nextCols: number) => {
    const nextState = resizeSeatMatrix(matrix, nextRows, nextCols)
    const movedCount = nextState.unseated.length - matrix.unseated.length
    setMatrix(nextState)
    setResizeNotice(movedCount > 0 ? t('resizeMovedToUnseated', { count: movedCount }) : null)
  }

  const handleUnseatedDragStart = (event: React.DragEvent<HTMLDivElement>, index: number) => {
    if (viewingHistory) {
      event.preventDefault()
      return
    }
    const source: DragSource = { from: 'unseated', index }
    dragSourceRef.current = source
    setDragSource(source)
    clearSelection()
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData(DRAG_MIME, DRAG_POOL_TOKEN)
    }
  }

  const handleSeatDragStart = (event: React.DragEvent<HTMLDivElement>, row: number, col: number) => {
    if (viewingHistory) {
      event.preventDefault()
      return
    }
    if (!seatAt(matrix, row, col)) return
    const source: DragSource = { from: 'seat', row, col }
    dragSourceRef.current = source
    setDragSource(source)
    clearSelection()
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData(DRAG_MIME, DRAG_SEAT_TOKEN)
    }
  }

  const handleDragEnd = () => {
    clearDragState()
  }

  const handleDragOverSeat = (event: React.DragEvent<HTMLDivElement>, row: number, col: number) => {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = viewingHistory ? 'none' : 'move'
    if (!viewingHistory) setDragOverSeat(`${row}-${col}`)
  }

  const handleDragLeaveSeat = (row: number, col: number) => {
    const key = `${row}-${col}`
    setDragOverSeat((prev) => (prev === key ? null : prev))
  }

  const performDrop = (source: DragSource, target: DropTarget) => {
    if (viewingHistory) return
    setMatrix((prev) => applySeatDrop(prev, source, target, { readOnly: viewingHistory }))
  }

  const handleDropOnSeat = (event: React.DragEvent<HTMLDivElement>, row: number, col: number) => {
    event.preventDefault()
    const source = dragSourceRef.current ?? dragSource
    clearDragState()
    if (viewingHistory || !source) return
    performDrop(source, { type: 'seat', row, col })
  }

  const handleDragOverPool = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = viewingHistory ? 'none' : 'move'
  }

  const handleDropOnPool = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    const source = dragSourceRef.current ?? dragSource
    clearDragState()
    if (viewingHistory || !source || source.from !== 'seat') return
    performDrop(source, { type: 'unseated' })
  }

  const handleClickSeat = (row: number, col: number) => {
    if (viewingHistory) return
    if (selectedSource) {
      performDrop(selectedSource, { type: 'seat', row, col })
      clearSelection()
      return
    }
    if (seatAt(matrix, row, col)) {
      setSelectedSource({ from: 'seat', row, col })
      setSelectedSeatKey(`${row}-${col}`)
      setSelectedPoolIndex(null)
    }
  }

  const handleClickPoolItem = (index: number) => {
    if (viewingHistory) return
    const isSame = selectedSource?.from === 'unseated' && selectedSource.index === index
    if (isSame) {
      clearSelection()
    } else {
      setSelectedSource({ from: 'unseated', index })
      setSelectedPoolIndex(index)
      setSelectedSeatKey(null)
    }
  }

  const handleMoveSelectedToPool = () => {
    if (viewingHistory || !selectedSource || selectedSource.from !== 'seat') return
    performDrop(selectedSource, { type: 'unseated' })
    clearSelection()
  }

  const handleKeyDownSeat = (event: React.KeyboardEvent<HTMLDivElement>, row: number, col: number) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      handleClickSeat(row, col)
    } else if (event.key === 'Escape') {
      clearSelection()
    }
  }

  const handleKeyDownPoolItem = (event: React.KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      handleClickPoolItem(index)
    } else if (event.key === 'Escape') {
      clearSelection()
    }
  }

  const handleRandomSeating = () => {
    if (viewingHistory) return
    const result = randomizeSeating(matrix, { readOnly: viewingHistory })
    if (!result.ok) {
      if (result.reason === 'notEnoughSeats') {
        toast.warning(
          t('randomNotEnoughSeats', { total: result.totalCount, seats: result.seatCount }),
        )
      }
      return
    }
    setMatrix(result.state)
    clearSelection()
    toast.success(t('randomDone'))
  }

  const refreshHistoryDates = async (cid: number) => {
    try {
      const dates = await getSeatingDates(cid)
      if (classIdRef.current === cid) setHistoryDates(Array.isArray(dates) ? dates : [])
    } catch {
      // Global interceptor already surfaced transport errors; keep prior dates.
    }
  }

  const handleSave = async () => {
    if (viewingHistory || classId === null) return
    const students = buildSaveStudents(matrix)
    if (students.length === 0) {
      toast.warning(t('saveEmptyStudents'))
      return
    }
    const cid = classId
    setSaving(true)
    setErrorMessage(null)
    try {
      await saveSeatingChart({
        class_id: cid,
        row_count: matrix.rowCount,
        column_count: matrix.columnCount,
        students,
      })
      toast.success(t('saveSuccess'))
      await refreshHistoryDates(cid)
    } catch (error) {
      setErrorMessage(resolveErrorMessage(error, t('saveFailed')))
    } finally {
      setSaving(false)
    }
  }

  const handleClear = async () => {
    if (viewingHistory || classId === null) return
    const cid = classId
    const confirmed = await confirmDialog({
      title: t('clearConfirmTitle'),
      message: t('clearConfirmMessage', { date: today }),
      confirmText: t('clearConfirmButton'),
      cancelText: t('cancelButton'),
      danger: true,
    })
    if (!confirmed) return
    setClearing(true)
    setErrorMessage(null)
    try {
      await clearSeatingChart(cid)
      if (classIdRef.current !== cid) return
      setMatrix((prev) => ({ ...prev, seated: [], unseated: [] }))
      clearSelection()
      clearDragState()
      setImportNotice(null)
      setResizeNotice(null)
      await refreshHistoryDates(cid)
      toast.success(t('clearSuccess'))
    } catch (error) {
      setErrorMessage(resolveErrorMessage(error, t('clearFailed')))
    } finally {
      setClearing(false)
    }
  }

  const handleTriggerImport = () => {
    if (!canImport) {
      toast.warning(t('importForbiddenNonEmpty'))
      return
    }
    fileInputRef.current?.click()
  }

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (viewingHistory || !canImport || classId === null) {
      toast.warning(t('importForbiddenNonEmpty'))
      return
    }
    const cid = classId
    setImporting(true)
    setErrorMessage(null)
    setImportNotice(null)
    try {
      let nameMap: Record<string, number> = {}
      try {
        const stuRes = await listStudents({ class_id: cid, page_size: 1000 })
        const map: Record<string, number> = {}
        for (const s of stuRes?.data ?? []) map[s.name] = s.id
        nameMap = map
      } catch {
        nameMap = {}
      }

      const aoa = await readSeatingExcelAoa(file)
      const parsed = parseSeatingAoa(aoa, nameMap)
      if (!parsed.ok) {
        const keyMap = {
          noSheet: 'importErrorNoSheet',
          emptyFile: 'importErrorEmptyFile',
          emptyGrid: 'importErrorEmptyGrid',
          emptyList: 'importErrorEmptyList',
          duplicateSeat: 'importErrorDuplicateSeat',
        } as const
        toast.warning(t(keyMap[parsed.error]))
        return
      }
      if (classIdRef.current !== cid) return

      if (parsed.mode === 'grid') {
        setMatrix({
          rowCount: parsed.rowCount,
          columnCount: parsed.columnCount,
          seated: parsed.seated,
          unseated: parsed.unseated,
        })
        toast.success(
          t('importGridSuccess', {
            count: parsed.totalCount,
            rows: parsed.rowCount,
            cols: parsed.columnCount,
          }),
        )
        const lines: string[] = []
        if (parsed.linkedCount > 0) lines.push(t('importLinkedInfo', { linked: parsed.linkedCount }))
        if (parsed.outOfRangeCount > 0) {
          lines.push(t('importOutOfRangeInfo', { count: parsed.outOfRangeCount }))
        }
        lines.push(t('importSaveReminder'))
        setImportNotice(lines)
      } else {
        setMatrix((prev) => ({ ...prev, seated: [], unseated: parsed.unseated }))
        toast.success(t('importListSuccess', { count: parsed.totalCount }))
        const lines: string[] = []
        if (parsed.linkedCount > 0) lines.push(t('importLinkedInfo', { linked: parsed.linkedCount }))
        lines.push(t('importSaveReminder'))
        setImportNotice(lines)
      }
      clearSelection()
      setResizeNotice(null)
    } catch {
      toast.warning(t('importParseFailed'))
    } finally {
      setImporting(false)
    }
  }

  const handleExport = () => {
    if (viewingHistory) return
    const rows = buildSeatingExportRows({
      rowCount: displayRowCount,
      columnCount: displayColumnCount,
      seated: displaySeated,
    })
    const dateLabel = viewingHistory ? historyDate : today
    downloadExcel(rows, buildSeatingExportFilename(dateLabel), SEATING_SHEET_NAME)
    toast.success(t('exportSuccess'))
  }

  const backToToday = () => {
    historyReqRef.current += 1
    setSelectedHistoryDate('')
    setViewingHistory(false)
    setHistoryDate('')
    clearSelection()
    clearDragState()
  }

  const handleHistoryChange = async (event: React.ChangeEvent<HTMLSelectElement>) => {
    const seq = ++historyReqRef.current
    const date = event.target.value
    setSelectedHistoryDate(date)
    setErrorMessage(null)
    if (!date) {
      backToToday()
      return
    }
    if (classId === null) return
    try {
      const data = await getSeatingChart(classId, date)
      if (seq !== historyReqRef.current) return
      setHistoryDate(date)
      setHistoryRowCount(data.row_count)
      setHistoryColumnCount(data.column_count)
      setHistoryRawStudents(data.students ?? [])
      setViewingHistory(true)
      clearSelection()
      clearDragState()
    } catch (error) {
      if (seq !== historyReqRef.current) return
      setSelectedHistoryDate('')
      setViewingHistory(false)
      setHistoryDate('')
      setErrorMessage(
        extractHttpStatus(error) === 404
          ? t('historyNotFound')
          : resolveErrorMessage(error, t('historyLoadFailed')),
      )
    }
  }

  const noClasses = !loading && classId === null && classes.length === 0 && !errorMessage

  return (
    <div className="space-y-4">
      <PageHeader title={t('pageTitle')} description={t('pageDescription')} />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('classLabel')}</span>
              <Select
                aria-label={t('classLabel')}
                className="w-40"
                value={classId ?? ''}
                disabled={viewingHistory}
                onChange={handleClassChange}
              >
                {classId === null ? (
                  <option value="">{t('classLabel')}</option>
                ) : null}
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('rowCountLabel')}</span>
              <Select
                aria-label={t('rowCountLabel')}
                className="w-20"
                value={matrix.rowCount}
                disabled={viewingHistory}
                onChange={handleRowCountChange}
              >
                {ROW_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('columnCountLabel')}</span>
              <Select
                aria-label={t('columnCountLabel')}
                className="w-20"
                value={matrix.columnCount}
                disabled={viewingHistory}
                onChange={handleColumnCountChange}
              >
                {COLUMN_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <span className="text-xs text-muted-foreground">
              {t('gridRangeHint', {
                minRows: MIN_ROWS,
                maxRows: MAX_ROWS,
                minCols: MIN_COLUMNS,
                maxCols: MAX_COLUMNS,
              })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!canRandom}
              onClick={handleRandomSeating}
            >
              {t('randomButton')}
            </Button>
            <Button
              type="button"
              disabled={viewingHistory || classId === null}
              loading={saving}
              onClick={handleSave}
            >
              {t('saveButton')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!canImport}
              loading={importing}
              onClick={handleTriggerImport}
            >
              {t('importButton')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={viewingHistory}
              onClick={handleExport}
            >
              {t('exportButton')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={viewingHistory || classId === null}
              loading={clearing}
              onClick={handleClear}
            >
              {t('clearButton')}
            </Button>
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          data-testid="seating-file-input"
          aria-label={t('importButton')}
          onChange={handleFileChange}
        />
      </Card>

      {errorMessage ? (
        <Alert variant="error" title={t('errorTitle')}>
          {errorMessage}
        </Alert>
      ) : null}
      {noClasses ? <Alert variant="warning">{t('noClassesAvailable')}</Alert> : null}
      {viewingHistory ? (
        <Alert variant="info" title={t('historyReadonlyBanner', { date: historyDate })} />
      ) : (
        <Alert variant="success" title={t('todayBanner', { today })} />
      )}
      {resizeNotice ? <Alert variant="info">{resizeNotice}</Alert> : null}
      {importNotice ? (
        <Alert variant="success">
          <div className="space-y-1">
            {importNotice.map((line, idx) => (
              <p key={idx}>{line}</p>
            ))}
          </div>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <UnseatedPool
          students={displayUnseated}
          readOnly={viewingHistory}
          selectedPoolIndex={selectedPoolIndex}
          hasSelectedSeat={selectedSource?.from === 'seat'}
          onMoveSelectedToPool={handleMoveSelectedToPool}
          onDragStartItem={handleUnseatedDragStart}
          onDragEnd={handleDragEnd}
          onDragOverPool={handleDragOverPool}
          onDropPool={handleDropOnPool}
          onClickItem={handleClickPoolItem}
          onKeyDownItem={handleKeyDownPoolItem}
        />

        <Card
          title={t('matrixTitle', { rows: displayRowCount, cols: displayColumnCount })}
          extra={
            <span className="text-xs font-normal text-muted-foreground">
              {viewingHistory ? t('matrixHintReadonly') : t('matrixHintEditable')}
            </span>
          }
        >
          {loading ? <LoadingState /> : null}
          <SeatGrid
            rowCount={displayRowCount}
            columnCount={displayColumnCount}
            seated={displaySeated}
            readOnly={viewingHistory}
            dragOverSeat={dragOverSeat}
            selectedSeatKey={selectedSeatKey}
            onDragStartSeat={handleSeatDragStart}
            onDragEnd={handleDragEnd}
            onDragOverSeat={handleDragOverSeat}
            onDragLeaveSeat={handleDragLeaveSeat}
            onDropSeat={handleDropOnSeat}
            onClickSeat={handleClickSeat}
            onKeyDownSeat={handleKeyDownSeat}
          />
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-muted-foreground">{t('historyLabel')}</span>
          <Select
            aria-label={t('historyLabel')}
            className="w-56"
            placeholder={t('historySelectPlaceholder')}
            value={selectedHistoryDate}
            onChange={handleHistoryChange}
          >
            {historyDates.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </Select>
          {viewingHistory ? (
            <Button type="button" variant="link" onClick={backToToday}>
              {t('backToToday')}
            </Button>
          ) : null}
        </div>
      </Card>
    </div>
  )
}
