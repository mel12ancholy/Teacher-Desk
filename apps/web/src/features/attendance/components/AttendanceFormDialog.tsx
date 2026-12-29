import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  RadioGroup,
  Select,
  toast,
} from '@teacher-desk/ui'
import { createAttendance, updateAttendance } from '../api'
import { extractDateKey } from '../calendar'
import { resolveInlineError } from '../errorDetail'
import {
  buildCreateAttendancePayload,
  buildUpdateAttendancePayload,
  isAttendanceStatus,
  validateAttendanceForm,
} from '../logic'
import {
  ATTENDANCE_STATUSES,
  type AttendanceFormErrors,
  type AttendanceFormValues,
  type AttendanceRecord,
  type AttendanceStatus,
  type ClassItem,
  type StudentItem,
} from '../types'

export interface AttendanceFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isEdit: boolean
  editingRow: AttendanceRecord | null
  students: StudentItem[]
  classes: ClassItem[]
  defaultClassId?: number | null
  defaultDate?: string
  onSaved?: () => void
}

function buildInitialForm(
  isEdit: boolean,
  editingRow: AttendanceRecord | null,
  defaultClassId?: number | null,
  defaultDate?: string,
): AttendanceFormValues {
  if (isEdit && editingRow) {
    return {
      student_id: editingRow.student_id,
      class_id: editingRow.class_id,
      date: extractDateKey(editingRow.date),
      status: isAttendanceStatus(editingRow.status) ? editingRow.status : 'present',
      remark: editingRow.remark ?? '',
    }
  }
  return {
    student_id: null,
    class_id: defaultClassId ?? null,
    date: defaultDate ?? '',
    status: 'present',
    remark: '',
  }
}

export function AttendanceFormDialog({
  open,
  onOpenChange,
  isEdit,
  editingRow,
  students,
  classes,
  defaultClassId,
  defaultDate,
  onSaved,
}: AttendanceFormDialogProps) {
  const { t } = useTranslation('attendance')
  const [form, setForm] = useState<AttendanceFormValues>(() =>
    buildInitialForm(isEdit, editingRow, defaultClassId, defaultDate),
  )
  const [wasOpen, setWasOpen] = useState(open)
  const [fieldErrors, setFieldErrors] = useState<AttendanceFormErrors>({})
  const [serverError, setServerError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Adjust form state synchronously during render when the dialog opens (avoids an extra effect commit).
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setForm(buildInitialForm(isEdit, editingRow, defaultClassId, defaultDate))
      setFieldErrors({})
      setServerError('')
      setSubmitting(false)
    }
  }

  const statusLabels: Record<AttendanceStatus, string> = {
    present: t('statusPresent'),
    absent: t('statusAbsent'),
    late: t('statusLate'),
    leave: t('statusLeave'),
  }
  const statusOptions = ATTENDANCE_STATUSES.map((value) => ({ value, label: statusLabels[value] }))

  const scopedStudents =
    form.class_id === null ? students : students.filter((s) => s.class_id === form.class_id)

  const handleClassChange = (raw: string) => {
    const nextClassId = raw ? Number(raw) : null
    setForm((prev) => {
      const studentStillValid =
        prev.student_id !== null &&
        students.some((s) => s.id === prev.student_id && s.class_id === nextClassId)
      return {
        ...prev,
        class_id: nextClassId,
        student_id: studentStillValid ? prev.student_id : null,
      }
    })
    setFieldErrors((prev) => ({ ...prev, class_id: undefined, student_id: undefined }))
  }

  const submitForm = async () => {
    const errors = validateAttendanceForm(form)
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }
    setFieldErrors({})
    setServerError('')
    setSubmitting(true)
    try {
      if (isEdit && editingRow) {
        await updateAttendance(editingRow.id, buildUpdateAttendancePayload(form))
        toast.success(t('updateSuccess'))
      } else {
        await createAttendance(buildCreateAttendancePayload(form))
        toast.success(t('createSuccess'))
      }
      onOpenChange(false)
      onSaved?.()
    } catch (err) {
      setServerError(resolveInlineError(err, t('saveFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('formDialogTitleEdit') : t('formDialogTitleCreate')}
      onSubmit={() => {
        void submitForm()
      }}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" loading={submitting}>
            {t('common:confirm')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {serverError ? <Alert variant="error">{serverError}</Alert> : null}

        <FormField
          label={t('formClassLabel')}
          required
          error={fieldErrors.class_id ? t(fieldErrors.class_id) : undefined}
        >
          <Select
            placeholder={t('emptySelectOption')}
            value={form.class_id === null ? '' : String(form.class_id)}
            disabled={isEdit}
            onChange={(e) => handleClassChange(e.target.value)}
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          label={t('formStudentLabel')}
          required
          error={fieldErrors.student_id ? t(fieldErrors.student_id) : undefined}
        >
          <Select
            placeholder={t('emptySelectOption')}
            value={form.student_id === null ? '' : String(form.student_id)}
            disabled={isEdit}
            onChange={(e) => {
              const next = e.target.value ? Number(e.target.value) : null
              setForm((prev) => ({ ...prev, student_id: next }))
              setFieldErrors((prev) => ({ ...prev, student_id: undefined }))
            }}
          >
            {scopedStudents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          label={t('formDateLabel')}
          required
          error={fieldErrors.date ? t(fieldErrors.date) : undefined}
        >
          <Input
            type="date"
            value={form.date}
            disabled={isEdit}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, date: e.target.value }))
              setFieldErrors((prev) => ({ ...prev, date: undefined }))
            }}
          />
        </FormField>

        <FormField
          label={t('common:status')}
          required
          error={fieldErrors.status ? t(fieldErrors.status) : undefined}
        >
          <RadioGroup
            aria-label={t('common:status')}
            value={form.status}
            options={statusOptions}
            onValueChange={(value) => {
              if (isAttendanceStatus(value)) {
                setForm((prev) => ({ ...prev, status: value }))
                setFieldErrors((prev) => ({ ...prev, status: undefined }))
              }
            }}
          />
        </FormField>

        <FormField label={t('remarkLabel')}>
          <Input
            value={form.remark}
            onChange={(e) => setForm((prev) => ({ ...prev, remark: e.target.value }))}
          />
        </FormField>
      </div>
    </Dialog>
  )
}

export default AttendanceFormDialog
