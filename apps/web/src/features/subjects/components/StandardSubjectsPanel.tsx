import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Alert,
  Button,
  Card,
  Dialog,
  Empty,
  FormField,
  Input,
  InputNumber,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  toast,
} from '@teacher-desk/ui'
import { useFormatters } from '@teacher-desk/i18n'
import { createSubject, deleteSubject, extractErrorDetail, updateSubject } from '../api'
import type { Subject } from '../types'
import { validateSubjectForm } from '../validation'

interface StandardSubjectsPanelProps {
  subjects: Subject[]
  loading?: boolean
  isAdmin: boolean
  onChanged: () => Promise<void> | void
}

interface SubjectFormState {
  name: string
  full_score: number | null
}

export function StandardSubjectsPanel({
  subjects,
  loading = false,
  isAdmin,
  onChanged,
}: StandardSubjectsPanelProps) {
  const { t } = useTranslation('subjects')
  const { formatNumber } = useFormatters()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Subject | null>(null)
  const [form, setForm] = useState<SubjectFormState>({ name: '', full_score: 100 })
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; full_score?: string }>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pageError, setPageError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', full_score: 100 })
    setFieldErrors({})
    setFormError(null)
    setDialogOpen(true)
  }

  const openEdit = (row: Subject) => {
    setEditing(row)
    setForm({ name: row.name, full_score: row.full_score ?? 100 })
    setFieldErrors({})
    setFormError(null)
    setDialogOpen(true)
  }

  const closeDialog = () => {
    setDialogOpen(false)
    setFormError(null)
    setFieldErrors({})
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    const check = validateSubjectForm(form)
    if (!check.valid) {
      setFieldErrors({
        name: check.field === 'name' ? t('subjectNameRequired') : undefined,
        full_score: check.field === 'full_score' ? t('fullScoreRangeError') : undefined,
      })
      return
    }
    setFieldErrors({})
    const body = { name: form.name.trim(), full_score: form.full_score as number }
    setSubmitting(true)
    try {
      if (editing) {
        await updateSubject(editing.id, body)
        toast.success(t('renameSuccess'))
      } else {
        await createSubject(body)
        toast.success(t('standardSubjectCreated'))
      }
      setDialogOpen(false)
      await onChanged()
    } catch (err) {
      setFormError(extractErrorDetail(err, t('common:operationFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (row: Subject) => {
    const confirmed = await confirmDialog({
      title: t('deleteStandardSubjectTitle'),
      message: t('deleteStandardSubjectConfirm', { name: row.name }),
      confirmText: t('common:delete'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    setDeleting(true)
    try {
      await deleteSubject(row.id)
      setPageError(null)
      toast.success(t('standardSubjectDeleted'))
      await onChanged()
    } catch (err) {
      // apiClient interceptor already emits one toast.error with backend detail; show inline too.
      setPageError(extractErrorDetail(err, t('common:operationFailed')))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Card
      title={t('standardSubjectsCount', { count: subjects.length })}
      extra={
        isAdmin ? (
          <Button type="button" onClick={openCreate}>
            {t('addStandardSubject')}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground" title={t('defaultFullScoreTip')}>
          {t('defaultFullScoreTip')}
        </p>
        {pageError ? <Alert variant="error">{pageError}</Alert> : null}

        {subjects.length === 0 && !loading ? (
          <Empty description={t('common:empty')} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('idLabel')}</TH>
                <TH>{t('subjectName')}</TH>
                <TH title={t('defaultFullScoreTip')}>{t('defaultFullScore')}</TH>
                {isAdmin ? <TH>{t('common:actions')}</TH> : null}
              </TR>
            </THead>
            <TBody>
              {subjects.map((row) => (
                <TR key={row.id}>
                  <TD>{row.id}</TD>
                  <TD>{row.name}</TD>
                  <TD>{formatNumber(row.full_score ?? 100, undefined, { maximumFractionDigits: 2 })}</TD>
                  {isAdmin ? (
                    <TD>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(row)}
                        >
                          {t('common:edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={deleting}
                          onClick={() => void handleDelete(row)}
                        >
                          {t('common:delete')}
                        </Button>
                      </div>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
        title={editing ? t('editStandardSubject') : t('addStandardSubject')}
        onSubmit={(e) => void handleSubmit(e)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={closeDialog}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" loading={submitting}>
              {t('common:confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {editing ? <Alert variant="info">{t('renameSyncTip')}</Alert> : null}
          {formError ? <Alert variant="error">{formError}</Alert> : null}
          <FormField label={t('subjectName')} error={fieldErrors.name}>
            <Input
              value={form.name}
              placeholder={t('subjectNamePlaceholder')}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
          </FormField>
          <FormField
            label={t('defaultFullScore')}
            error={fieldErrors.full_score}
            hint={t('fullScoreInputTip')}
          >
            <InputNumber
              value={form.full_score}
              min={1}
              max={300}
              step={10}
              onChange={(value) => setForm((prev) => ({ ...prev, full_score: value }))}
            />
          </FormField>
        </div>
      </Dialog>
    </Card>
  )
}
