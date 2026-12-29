import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  Select,
  confirmDialog,
} from '@teacher-desk/ui'
import { updateStudent } from '../api'
import { buildBatchUpdatePayload, type BatchEditFormValues } from '../batchEdit'
import { extractErrorDetail } from '../errorDetail'
import type { ClassItem, Student } from '../types'

export interface BatchEditDoneResult {
  successCount: number
  failCount: number
  errorMessages: string[]
}

export interface StudentBatchEditDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classes: ClassItem[]
  selectedStudents: Student[]
  onDone: (result: BatchEditDoneResult) => void
}

const EMPTY_FORM: BatchEditFormValues = {
  class_id: null,
  phone: '',
  parent_phone: '',
  address: '',
}

export function StudentBatchEditDialog({
  open,
  onOpenChange,
  classes,
  selectedStudents,
  onDone,
}: StudentBatchEditDialogProps) {
  const { t } = useTranslation('students')
  const [form, setForm] = useState<BatchEditFormValues>(EMPTY_FORM)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const resetForm = useCallback(() => {
    setForm({ ...EMPTY_FORM })
    setValidationError(null)
    setSubmitting(false)
  }, [])

  useEffect(() => {
    if (open) resetForm()
  }, [open, resetForm])

  const handleSubmit = async () => {
    if (submitting) return
    setValidationError(null)

    if (selectedStudents.length === 0) {
      setValidationError(t('batchEditNoSelection'))
      return
    }

    const updateData = buildBatchUpdatePayload(form)
    if (Object.keys(updateData).length === 0) {
      setValidationError(t('batchEditNoFields'))
      return
    }

    const confirmed = await confirmBatchEdit(
      t('batchEditConfirmTitle'),
      t('batchEditConfirmMessage', { count: selectedStudents.length }),
      t('batchEditConfirmOk'),
      t('common:cancel'),
    )
    if (!confirmed) return

    setSubmitting(true)
    let successCount = 0
    let failCount = 0
    const errorMessages: string[] = []

    try {
      for (const student of selectedStudents) {
        try {
          await updateStudent(student.id, updateData)
          successCount += 1
        } catch (err) {
          failCount += 1
          errorMessages.push(
            t('studentErrorItem', {
              name: student.name,
              message: extractErrorDetail(err) ?? t('unknownError'),
            }),
          )
        }
      }
      onDone({ successCount, failCount, errorMessages })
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
      title={t('batchEditDialogTitle')}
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
            {t('batchEditSubmitButton', { count: selectedStudents.length })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert variant="info">
          {t('selectedStudentsInfo', { count: selectedStudents.length })}
        </Alert>

        {validationError ? (
          <Alert variant="warning">{validationError}</Alert>
        ) : null}

        <FormField label={t('batchEditClassLabel')}>
          <Select
            value={form.class_id ?? ''}
            placeholder={t('noChangePlaceholder')}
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

        <FormField label={t('batchEditPhoneLabel')}>
          <Input
            value={form.phone}
            placeholder={t('leaveEmptyPlaceholder')}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, phone: e.target.value }))
            }
          />
        </FormField>

        <FormField label={t('batchEditParentPhoneLabel')}>
          <Input
            value={form.parent_phone}
            placeholder={t('leaveEmptyPlaceholder')}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, parent_phone: e.target.value }))
            }
          />
        </FormField>

        <FormField label={t('batchEditAddressLabel')}>
          <Input
            value={form.address}
            placeholder={t('leaveEmptyPlaceholder')}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, address: e.target.value }))
            }
          />
        </FormField>
      </div>
    </Dialog>
  )
}

function confirmBatchEdit(
  title: string,
  message: string,
  confirmText: string,
  cancelText: string,
): Promise<boolean> {
  return confirmDialog({ title, message, confirmText, cancelText })
}

export default StudentBatchEditDialog
