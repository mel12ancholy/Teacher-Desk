import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  Empty,
  Input,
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
import { resolveInlineError } from '../errorDetail'
import {
  buildBatchAttendancesPayload,
  buildDayRows,
  hasDuplicateDayRecords,
  isAttendanceStatus,
  normalizeAttendanceListResponse,
  updateRowRemark,
  updateRowStatus,
} from '../logic'
import {
  ATTENDANCE_STATUSES,
  type AttendanceRecord,
  type AttendanceStatus,
  type RosterAttendanceRow,
  type StudentItem,
} from '../types'

export interface AttendanceDayDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  date: string
  classId: number | null
  students: StudentItem[]
  attendances?: AttendanceRecord[]
  onSaved?: () => void
}

export function AttendanceDayDialog({
  open,
  onOpenChange,
  date,
  classId,
  students,
  attendances,
  onSaved,
}: AttendanceDayDialogProps) {
  const { t } = useTranslation('attendance')
  const [rows, setRows] = useState<RosterAttendanceRow[]>(() =>
    buildDayRows(students, attendances ?? [], date, classId, 'present'),
  )
  const [errorMessage, setErrorMessage] = useState('')
  const [batchErrors, setBatchErrors] = useState<string[]>([])
  const [batchCounts, setBatchCounts] = useState<{ success: number; failed: number } | null>(null)
  const [hasDuplicates, setHasDuplicates] = useState<boolean>(() =>
    hasDuplicateDayRecords(attendances ?? [], date, classId),
  )
  const [submitting, setSubmitting] = useState(false)

  // Track manually edited student_ids and whether unsaved session wrote rows needing parent refresh.
  const dirtyIdsRef = useRef<Set<number>>(new Set())
  const needsRefreshRef = useRef(false)
  const studentsRef = useRef(students)
  studentsRef.current = students
  const attendancesRef = useRef(attendances ?? [])
  attendancesRef.current = attendances ?? []
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  // Rebuild only when dialog opens or target date / class range changes (not on parent array identity).
  useEffect(() => {
    if (!open) return
    dirtyIdsRef.current = new Set()
    setErrorMessage('')
    setBatchErrors([])
    setBatchCounts(null)

    const propList = attendancesRef.current
    setRows(buildDayRows(studentsRef.current, propList, date, classId, 'present'))
    setHasDuplicates(hasDuplicateDayRecords(propList, date, classId))

    if (!classId || !date) return
    let cancelled = false
    listAttendances({
      class_id: classId,
      start_date: date,
      end_date: date,
      page: 1,
      page_size: 10000,
    })
      .then((res) => {
        if (cancelled) return
        const fetched = normalizeAttendanceListResponse(res).items
        setHasDuplicates(hasDuplicateDayRecords(fetched, date, classId))
        const baseRows = buildDayRows(studentsRef.current, fetched, date, classId, 'present')
        setRows((prev) => {
          const prevByStudent = new Map(prev.map((r) => [r.student_id, r]))
          return baseRows.map((row) => {
            if (!dirtyIdsRef.current.has(row.student_id)) return row
            const local = prevByStudent.get(row.student_id)
            return local ? { ...row, status: local.status, remark: local.remark } : row
          })
        })
      })
      .catch(() => {
        // Keep current local rows when refresh fails.
      })
    return () => {
      cancelled = true
    }
    // Intentionally only rebuild on session/date/class changes, not students/attendances identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, date, classId])

  // If parent closes the dialog externally, still flush a pending partial-success refresh once.
  useEffect(() => {
    if (!open && needsRefreshRef.current) {
      needsRefreshRef.current = false
      onSavedRef.current?.()
    }
  }, [open])

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && needsRefreshRef.current) {
      needsRefreshRef.current = false
      onSaved?.()
    }
    onOpenChange(nextOpen)
  }

  const statusLabels: Record<AttendanceStatus, string> = {
    present: t('statusPresent'),
    absent: t('statusAbsent'),
    late: t('statusLate'),
    leave: t('statusLeave'),
  }

  const saveDay = async () => {
    if (!classId || !date) {
      setErrorMessage(t('missingParams'))
      return
    }
    setSubmitting(true)
    setErrorMessage('')
    setBatchErrors([])
    setBatchCounts(null)
    try {
      const result = await createAttendancesBatch(
        buildBatchAttendancesPayload(rows, classId, date),
      )
      const success = Number(result.success ?? 0)
      const failed = Number(result.failed ?? 0)
      const errors = Array.isArray(result.errors) ? result.errors : []
      const otherErrors =
        errors.length === 0 && !(success > 0 && failed === 0) && result.message
          ? [result.message]
          : errors

      if (success > 0 && failed === 0) {
        needsRefreshRef.current = false
        dirtyIdsRef.current.clear()
        toast.success(t('daySaveSuccess', { count: success }))
        onOpenChange(false)
        onSaved?.()
      } else {
        if (success > 0) needsRefreshRef.current = true
        setBatchCounts({ success, failed })
        setBatchErrors(otherErrors.length > 0 ? otherErrors : [t('saveFailed')])
      }
    } catch (err) {
      setErrorMessage(resolveInlineError(err, t('saveFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  const saveDisabled = submitting || Boolean(classId && date && rows.length === 0)

  return (
    <Dialog
      open={open}
      onOpenChange={handleDialogOpenChange}
      title={t('dayDialogTitle')}
      className="max-w-3xl"
      onSubmit={() => {
        void saveDay()
      }}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" loading={submitting} disabled={saveDisabled}>
            {t('saveAttendance')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('dayRecordsSubtitle', { date })}</p>

        {hasDuplicates ? <Alert variant="info">{t('dayDuplicateRecordsNotice')}</Alert> : null}
        {errorMessage ? <Alert variant="error">{errorMessage}</Alert> : null}
        {batchErrors.length > 0 ? (
          <Alert
            variant="warning"
            title={
              batchCounts
                ? t('batchPartialWarning', {
                    success: batchCounts.success,
                    failed: batchCounts.failed,
                  })
                : undefined
            }
          >
            <ul className="list-disc pl-5">
              {batchErrors.map((item, idx) => (
                <li key={`${idx}-${item}`}>{item}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        {rows.length === 0 ? (
          <Empty description={t('classHasNoStudents')} />
        ) : (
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
                          dirtyIdsRef.current.add(row.student_id)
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
                      onChange={(e) => {
                        dirtyIdsRef.current.add(row.student_id)
                        setRows((prev) => updateRowRemark(prev, row.student_id, e.target.value))
                      }}
                    />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    </Dialog>
  )
}

export default AttendanceDayDialog
