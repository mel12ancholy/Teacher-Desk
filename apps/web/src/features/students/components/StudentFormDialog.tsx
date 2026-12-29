import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  RadioGroup,
  Select,
  Textarea,
} from '@teacher-desk/ui'
import { extractErrorDetail } from '../errorDetail'
import type { ClassItem, Student, StudentPayload } from '../types'
import { validateStudentForm, type StudentFormErrorKeys } from '../validation'

export interface StudentFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isEdit: boolean
  student: Student | null
  classes: ClassItem[]
  onSubmit: (payload: StudentPayload) => Promise<void> | void
}

interface StudentFormState {
  name: string
  student_no: string
  gender: string
  class_id: number | null
  phone: string
  parent_phone: string
  address: string
}

function buildInitialForm(
  isEdit: boolean,
  student: Student | null,
  classes: ClassItem[],
): StudentFormState {
  if (isEdit && student) {
    return {
      name: student.name ?? '',
      student_no: student.student_no ?? '',
      gender: student.gender || 'male',
      class_id: student.class_id ?? null,
      phone: student.phone ?? '',
      parent_phone: student.parent_phone ?? '',
      address: student.address ?? '',
    }
  }
  return {
    name: '',
    student_no: '',
    gender: 'male',
    class_id: classes[0]?.id ?? null,
    phone: '',
    parent_phone: '',
    address: '',
  }
}

export function StudentFormDialog({
  open,
  onOpenChange,
  isEdit,
  student,
  classes,
  onSubmit,
}: StudentFormDialogProps) {
  const { t } = useTranslation('students')
  const [form, setForm] = useState<StudentFormState>(() =>
    buildInitialForm(isEdit, student, classes),
  )
  const [errorKeys, setErrorKeys] = useState<StudentFormErrorKeys>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Re-initialize whenever the dialog opens or switches target record.
  // `classes` is intentionally read from the opening snapshot so async class
  // refreshes never wipe out in-progress form input.
  useEffect(() => {
    if (open) {
      setForm(buildInitialForm(isEdit, student, classes))
      setErrorKeys({})
      setServerError(null)
      setSubmitting(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isEdit, student])

  const handleSubmit = async () => {
    if (submitting) return
    const nextErrors = validateStudentForm(form)
    if (Object.keys(nextErrors).length > 0 || form.class_id === null) {
      setErrorKeys(nextErrors)
      return
    }

    const payload: StudentPayload = {
      name: form.name,
      student_no: form.student_no,
      gender: form.gender,
      class_id: form.class_id,
      phone: form.phone,
      parent_phone: form.parent_phone,
      address: form.address,
    }

    setSubmitting(true)
    setServerError(null)
    try {
      await onSubmit(payload)
      onOpenChange(false)
    } catch (err) {
      setServerError(extractErrorDetail(err) ?? t('saveFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onOpenChange(false)
      }}
      title={isEdit ? t('editStudent') : t('addStudent')}
      onSubmit={() => {
        void handleSubmit()
      }}
      className="max-w-2xl"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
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
          label={t('name')}
          required
          error={errorKeys.name ? t(errorKeys.name) : undefined}
        >
          <Input
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
          />
        </FormField>

        <FormField
          label={t('studentNo')}
          required
          error={errorKeys.student_no ? t(errorKeys.student_no) : undefined}
          hint={t('studentNoUniqueHint')}
        >
          <Input
            value={form.student_no}
            disabled={isEdit}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, student_no: e.target.value }))
            }
          />
        </FormField>

        <FormField label={t('gender')}>
          <RadioGroup
            value={form.gender}
            onValueChange={(value) => setForm((prev) => ({ ...prev, gender: value }))}
            options={[
              { value: 'male', label: t('genderMale') },
              { value: 'female', label: t('genderFemale') },
            ]}
          />
        </FormField>

        <FormField
          label={t('className')}
          required
          error={errorKeys.class_id ? t(errorKeys.class_id) : undefined}
        >
          <Select
            value={form.class_id ?? ''}
            placeholder={t('selectClassPlaceholder')}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                class_id: e.target.value ? Number(e.target.value) : null,
              }))
            }
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField label={t('phone')}>
          <Input
            value={form.phone}
            onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
          />
        </FormField>

        <FormField label={t('parentPhone')}>
          <Input
            value={form.parent_phone}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, parent_phone: e.target.value }))
            }
          />
        </FormField>

        <FormField label={t('address')}>
          <Textarea
            rows={2}
            value={form.address}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, address: e.target.value }))
            }
          />
        </FormField>
      </div>
    </Dialog>
  )
}

export default StudentFormDialog
