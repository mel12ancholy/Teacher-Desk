import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  Select,
  Textarea,
  toast,
} from '@teacher-desk/ui'
import { createHomework, updateHomework } from '../api'
import { resolveErrorMessage } from '../errorDetail'
import {
  isValidDateTimeLocalInput,
  toDateTimeLocalInput,
  toLocalIsoDateTime,
  validateHomeworkForm,
  type HomeworkFormErrors,
} from '../homeworkLogic'
import type { ClassItem, HomeworkItem, SubjectItem } from '../types'

export interface HomeworkFormDialogProps {
  open: boolean
  homework: HomeworkItem | null
  classes: readonly ClassItem[]
  subjects: readonly SubjectItem[]
  isStaff: boolean
  defaultClassId?: number | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void | Promise<void>
}

export default function HomeworkFormDialog({
  open,
  homework,
  classes,
  subjects,
  isStaff,
  defaultClassId = null,
  onOpenChange,
  onSaved,
}: HomeworkFormDialogProps) {
  const { t } = useTranslation('homework')
  const { t: tc } = useTranslation('common')
  const [title, setTitle] = useState('')
  const [classId, setClassId] = useState<number | null>(null)
  const [subjectId, setSubjectId] = useState<number | null>(null)
  const [dueDateLocal, setDueDateLocal] = useState('')
  const [content, setContent] = useState('')
  const [fieldErrors, setFieldErrors] = useState<HomeworkFormErrors>({})
  const [dueDateError, setDueDateError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle(homework?.title ?? '')
    setClassId(homework?.class_id ?? defaultClassId)
    setSubjectId(homework?.subject_id ?? null)
    setDueDateLocal(toDateTimeLocalInput(homework?.due_date))
    setContent(homework?.content ?? '')
    setFieldErrors({})
    setDueDateError(null)
    setSubmitError(null)
  }, [open, homework, defaultClassId])

  const handleSubmit = async (_event: FormEvent<HTMLFormElement>) => {
    if (!isStaff) return
    const errors = validateHomeworkForm({ title, classId })
    setFieldErrors(errors)
    const invalidDueDate = !isValidDateTimeLocalInput(dueDateLocal)
    setDueDateError(invalidDueDate ? t('errorDueDateInvalid') : null)
    if (Object.keys(errors).length > 0 || invalidDueDate || classId === null) return

    setSubmitting(true)
    try {
      if (homework) {
        // Backend PUT skips null (`is not None`); '' actually clears existing content.
        await updateHomework(homework.id, {
          title: title.trim(),
          content: content.trim() === '' ? '' : content,
          subject_id: subjectId,
          due_date: toLocalIsoDateTime(dueDateLocal),
        })
        toast.success(t('updateSuccess'))
      } else {
        await createHomework({
          title: title.trim(),
          content: content.trim() === '' ? null : content,
          class_id: classId,
          subject_id: subjectId,
          due_date: toLocalIsoDateTime(dueDateLocal),
        })
        toast.success(t('createSuccess'))
      }
      onOpenChange(false)
      try {
        await onSaved()
      } catch {
        // Page reload handles its own errors.
      }
    } catch (error) {
      setSubmitError(resolveErrorMessage(error, t('saveFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={homework ? t('editDialogTitle') : t('createDialogTitle')}
      onSubmit={(event) => void handleSubmit(event)}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {tc('cancel')}
          </Button>
          <Button type="submit" loading={submitting}>
            {homework ? tc('save') : t('publishSubmitButton')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submitError ? (
          <Alert variant="error" data-testid="homework-form-error">
            {submitError}
          </Alert>
        ) : null}

        <FormField
          label={t('titleLabel')}
          error={fieldErrors.title ? t(fieldErrors.title) : undefined}
        >
          <Input
            value={title}
            placeholder={t('titlePlaceholder')}
            onChange={(event) => setTitle(event.target.value)}
          />
        </FormField>

        <FormField
          label={t('classLabel')}
          error={fieldErrors.class_id ? t(fieldErrors.class_id) : undefined}
          hint={homework ? t('editClassLockedHint') : undefined}
        >
          <Select
            value={classId ?? ''}
            disabled={Boolean(homework)}
            onChange={(event) =>
              setClassId(event.target.value === '' ? null : Number(event.target.value))
            }
          >
            <option value="">{t('selectClassPlaceholder')}</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField label={t('subjectLabel')}>
          <Select
            value={subjectId ?? ''}
            onChange={(event) =>
              setSubjectId(event.target.value === '' ? null : Number(event.target.value))
            }
          >
            <option value="">{t('selectSubjectPlaceholder')}</option>
            {subjects.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {sub.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField label={t('dueDateLabel')} error={dueDateError ?? undefined}>
          <Input
            type="datetime-local"
            value={dueDateLocal}
            onChange={(event) => setDueDateLocal(event.target.value)}
          />
        </FormField>

        <FormField label={t('contentLabel')}>
          <Textarea
            value={content}
            rows={4}
            placeholder={t('contentPlaceholder')}
            onChange={(event) => setContent(event.target.value)}
          />
        </FormField>

        {homework ? (
          <p className="text-xs text-muted-foreground">{t('editOptionalFieldsHint')}</p>
        ) : null}
      </div>
    </Dialog>
  )
}
