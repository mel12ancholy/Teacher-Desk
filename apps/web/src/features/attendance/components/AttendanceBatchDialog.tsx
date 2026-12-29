import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  Empty,
  FormField,
  Input,
  LoadingState,
  RadioGroup,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  toast,
} from '@teacher-desk/ui'
import { createAttendancesBatch, listAttendances } from '../api'
import { formatLocalDate } from '../calendar'
import { resolveInlineError } from '../errorDetail'
import {
  applyRemarkToAllRows,
  applyStatusToAllRows,
  buildBatchAttendancesPayload,
  buildDayRows,
  isAttendanceStatus,
  isValidIsoDateOnly,
  normalizeAttendanceListResponse,
  updateRowRemark,
  updateRowStatus,
} from '../logic'
import {
  ATTENDANCE_STATUSES,
  type AttendanceStatus,
  type ClassItem,
  type RosterAttendanceRow,
  type StudentItem,
} from '../types'

export interface AttendanceBatchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classes: ClassItem[]
  students: StudentItem[]
  initialClassId?: number | null
  initialDate?: string
  onSaved?: () => void
}

export function AttendanceBatchDialog({
  open,
  onOpenChange,
  classes,
  students,
  initialClassId,
  initialDate,
  onSaved,
}: AttendanceBatchDialogProps) {
  const { t } = useTranslation('attendance')
  const initialD = initialDate ?? formatLocalDate(new Date())
  const [classId, setClassId] = useState<number | null>(initialClassId ?? null)
  const [date, setDate] = useState<string>(initialD)
  const [defaultStatus, setDefaultStatus] = useState<AttendanceStatus>('present')
  const defaultStatusRef = useRef<AttendanceStatus>('present')
  const [rows, setRows] = useState<RosterAttendanceRow[]>([])
  // loadedKey identifies the `${classId}|${date}` key that `rows` were loaded for.
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [loadingRows, setLoadingRows] = useState<boolean>(() =>
    Boolean((initialClassId ?? null) && isValidIsoDateOnly(initialD)),
  )
  const statusDirtyRef = useRef<Set<number>>(new Set())
  const studentsRef = useRef(students)
  studentsRef.current = students
  const tRef = useRef(t)
  tRef.current = t

  const [submitting, setSubmitting] = useState(false)
  const [uniformRemark, setUniformRemark] = useState('')
  const [classError, setClassError] = useState('')
  const [dateError, setDateError] = useState('')
  const [serverError, setServerError] = useState('')
  const [batchErrors, setBatchErrors] = useState<string[]>([])
  const [batchSummary, setBatchSummary] = useState('')

  // Reset local form state when dialog opens.
  useEffect(() => {
    if (!open) return
    const nextClassId = initialClassId ?? null
    const nextDate = initialDate ?? formatLocalDate(new Date())
    setClassId(nextClassId)
    setDate(nextDate)
    setDefaultStatus('present')
    defaultStatusRef.current = 'present'
    setUniformRemark('')
    statusDirtyRef.current.clear()
    setClassError('')
    setDateError('')
    setServerError('')
    setBatchErrors([])
    setBatchSummary('')
    setSubmitting(false)
    setRows([])
    setLoadedKey(null)
    setLoadingRows(Boolean(nextClassId && isValidIsoDateOnly(nextDate)))
  }, [open, initialClassId, initialDate])

  // Load existing records for the selected class and date; keyed by `${classId}|${date}`.
  useEffect(() => {
    if (!open) return
    statusDirtyRef.current.clear()
    const validKey = classId && isValidIsoDateOnly(date) ? `${classId}|${date}` : null
    setRows([])
    setLoadedKey(null)
    if (!classId || !validKey) {
      setLoadingRows(false)
      return
    }
    let cancelled = false
    setLoadingRows(true)
    listAttendances({
      class_id: classId,
      start_date: date,
      end_date: date,
      page: 1,
      page_size: 10000,
    })
      .then((res) => {
        if (cancelled) return
        const existing = normalizeAttendanceListResponse(res).items
        statusDirtyRef.current.clear()
        setRows(buildDayRows(studentsRef.current, existing, date, classId, defaultStatusRef.current))
        setLoadedKey(validKey)
        setLoadingRows(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        statusDirtyRef.current.clear()
        setRows(buildDayRows(studentsRef.current, [], date, classId, defaultStatusRef.current))
        setLoadedKey(validKey)
        setServerError(resolveInlineError(err, tRef.current('loadListFailed')))
        setLoadingRows(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, classId, date])

  const statusLabels: Record<AttendanceStatus, string> = {
    present: t('statusPresent'),
    absent: t('statusAbsent'),
    late: t('statusLate'),
    leave: t('statusLeave'),
  }
  const statusOptions = ATTENDANCE_STATUSES.map((value) => ({ value, label: statusLabels[value] }))

  const currentKey = classId && isValidIsoDateOnly(date) ? `${classId}|${date}` : null
  const rosterReady = !loadingRows && currentKey !== null && loadedKey === currentKey
  const submitDisabled = loadingRows || (classId !== null && loadedKey !== currentKey)

  const handleDefaultStatusChange = (value: string) => {
    if (!isAttendanceStatus(value)) return
    setDefaultStatus(value)
    defaultStatusRef.current = value
    // Radio only touches rows without a saved record AND without manual status edits.
    setRows((prev) =>
      prev.map((row) =>
        row.hasRecord || statusDirtyRef.current.has(row.student_id)
          ? row
          : { ...row, status: value },
      ),
    )
  }

  const submitBatch = async () => {
    if (loadingRows || submitting) return
    setClassError('')
    setDateError('')
    if (!classId) {
      setClassError(t('classRequired'))
      return
    }
    if (!date) {
      setDateError(t('dateRequired'))
      return
    }
    if (!isValidIsoDateOnly(date)) {
      setDateError(t('dateInvalid'))
      return
    }
    const key = `${classId}|${date}`
    if (loadedKey !== key) return
    if (rows.length === 0) {
      setServerError(t('classHasNoStudents'))
      return
    }

    setSubmitting(true)
    setServerError('')
    setBatchErrors([])
    setBatchSummary('')
    try {
      const result = await createAttendancesBatch(
        buildBatchAttendancesPayload(rows, classId, date),
      )
      const success = Number(result.success ?? 0)
      const failed = Number(result.failed ?? 0)
      const errors = Array.isArray(result.errors) ? result.errors : []

      if (failed === 0 && success > 0) {
        toast.success(t('batchSuccessCount', { count: success }))
        onSaved?.()
        onOpenChange(false)
      } else {
        setBatchSummary(t('batchPartialWarning', { success, failed }))
        setBatchErrors(errors.length > 0 ? errors : [t('batchSaveFailed')])
        toast.warning(t('batchPartialWarning', { success, failed }))
        onSaved?.()
      }
    } catch (err) {
      setServerError(resolveInlineError(err, t('batchSaveFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('batchDialogTitle')}
      className="max-w-3xl"
      onSubmit={() => {
        void submitBatch()
      }}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" loading={submitting} disabled={submitDisabled}>
            {t('confirmBatch')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('batchClassLabel')} required error={classError || undefined}>
            <Select
              placeholder={t('emptySelectOption')}
              value={classId === null ? '' : String(classId)}
              onChange={(e) => {
                const next = e.target.value ? Number(e.target.value) : null
                setClassId(next)
                setClassError('')
                setLoadedKey(null)
                setRows([])
                statusDirtyRef.current.clear()
              }}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('batchDateLabel')} required error={dateError || undefined}>
            <Input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value)
                setDateError('')
                setLoadedKey(null)
                setRows([])
                statusDirtyRef.current.clear()
              }}
            />
          </FormField>
        </div>

        <FormField label={t('defaultStatusLabel')} hint={t('defaultStatusHint')}>
          <RadioGroup
            aria-label={t('defaultStatusLabel')}
            value={defaultStatus}
            options={statusOptions}
            onValueChange={handleDefaultStatusChange}
          />
        </FormField>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <FormField label={t('batchUniformRemarkLabel')} className="w-56">
              <Input
                aria-label={t('batchUniformRemarkLabel')}
                value={uniformRemark}
                onChange={(e) => setUniformRemark(e.target.value)}
              />
            </FormField>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!rosterReady}
              onClick={() => setRows((prev) => applyRemarkToAllRows(prev, uniformRemark))}
            >
              {t('applyRemarkToAll')}
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!rosterReady}
            onClick={() => {
              statusDirtyRef.current.clear()
              setRows((prev) => applyStatusToAllRows(prev, defaultStatus))
            }}
          >
            {t('applyDefaultToAll')}
          </Button>
        </div>

        {serverError ? <Alert variant="error">{serverError}</Alert> : null}
        {batchErrors.length > 0 ? (
          <Alert variant="warning" title={batchSummary || undefined}>
            <ul className="list-disc pl-5">
              {batchErrors.map((item, idx) => (
                <li key={`${idx}-${item}`}>{item}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        {loadingRows ? <LoadingState /> : null}

        {!loadingRows && (rows.length === 0 || !rosterReady) ? (
          <Empty description={t('classHasNoStudents')} />
        ) : null}

        {rosterReady && rows.length > 0 ? (
          <Table>
            <THead>
              <TR>
                <TH>{t('tableStudentName')}</TH>
                <TH>{t('tableStudentNo')}</TH>
                <TH>{t('common:status')}</TH>
                <TH>{t('tableRemark')}</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((row) => (
                <TR key={row.student_id}>
                  <TD>{row.name}</TD>
                  <TD>{row.student_no}</TD>
                  <TD>
                    <Select
                      aria-label={t('rowStatusLabel', { name: row.name })}
                      value={row.status}
                      onChange={(e) => {
                        const next = e.target.value
                        if (isAttendanceStatus(next)) {
                          statusDirtyRef.current.add(row.student_id)
                          setRows((prev) => updateRowStatus(prev, row.student_id, next))
                        }
                      }}
                    >
                      {ATTENDANCE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {statusLabels[s]}
                        </option>
                      ))}
                    </Select>
                  </TD>
                  <TD>
                    <Input
                      aria-label={t('rowRemarkLabel', { name: row.name })}
                      value={row.remark}
                      onChange={(e) =>
                        setRows((prev) => updateRowRemark(prev, row.student_id, e.target.value))
                      }
                    />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : null}
      </div>
    </Dialog>
  )
}

export default AttendanceBatchDialog
