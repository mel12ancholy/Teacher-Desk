import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@teacher-desk/i18n'
import { useAuthStore } from '@web/app/authStore'
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  InputNumber,
  LoadingState,
  PageHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  toast,
} from '@teacher-desk/ui'
import { createClass, deleteClass, listClasses, updateClass } from './api'
import type { ClassItem, ClassPayload } from './types'

function extractErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: unknown }).response
  if (!response || typeof response !== 'object') return null
  const data = (response as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null
  const detail = (data as { detail?: unknown }).detail
  return typeof detail === 'string' && detail.trim() !== '' ? detail : null
}

export default function ClassesPage() {
  const { t } = useTranslation('classes')
  const { formatDate } = useFormatters()
  const isAdmin = useAuthStore((state) => state.isAdmin)

  const [classes, setClasses] = useState<ClassItem[]>([])
  const [loading, setLoading] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [isEdit, setIsEdit] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState<{ name: string; grade: number | null }>({
    name: '',
    grade: 1,
  })
  const [nameError, setNameError] = useState<string | undefined>(undefined)
  const [gradeError, setGradeError] = useState<string | undefined>(undefined)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const loadClasses = useCallback(async () => {
    setLoading(true)
    try {
      const data = await listClasses()
      setClasses(Array.isArray(data) ? data : [])
      setPageError(null)
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void loadClasses()
  }, [loadClasses])

  const handleAdd = () => {
    setIsEdit(false)
    setEditingId(null)
    setForm({ name: '', grade: 1 })
    setNameError(undefined)
    setGradeError(undefined)
    setDialogError(null)
    setDialogOpen(true)
  }

  const handleEdit = (row: ClassItem) => {
    setIsEdit(true)
    setEditingId(row.id)
    setForm({ name: row.name, grade: row.grade ?? 1 })
    setNameError(undefined)
    setGradeError(undefined)
    setDialogError(null)
    setDialogOpen(true)
  }

  const handleDelete = async (row: ClassItem) => {
    const confirmed = await confirmDialog({
      title: t('common:info'),
      message: t('deleteConfirmMessage'),
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    try {
      await deleteClass(row.id)
      toast.success(t('deleteSuccess'))
      setPageError(null)
      await loadClasses()
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('deleteFailed'))
    }
  }

  const handleSubmit = async () => {
    if (saving) return
    if (!form.name.trim()) {
      setNameError(t('classNameRequired'))
      return
    }
    setNameError(undefined)
    if (
      form.grade === null ||
      !Number.isInteger(form.grade) ||
      form.grade < 1 ||
      form.grade > 12
    ) {
      setGradeError(t('gradeInvalid'))
      return
    }
    setGradeError(undefined)
    setDialogError(null)
    setSaving(true)
    const payload: ClassPayload = { name: form.name, grade: form.grade }
    try {
      if (isEdit && editingId !== null) {
        await updateClass(editingId, payload)
        toast.success(t('updateSuccess'))
      } else {
        await createClass(payload)
        toast.success(t('createSuccess'))
      }
      setDialogOpen(false)
      await loadClasses()
    } catch (err) {
      setDialogError(extractErrorDetail(err) ?? t('operationFailed'))
    } finally {
      setSaving(false)
    }
  }

  const columnCount = isAdmin ? 6 : 5

  return (
    <div className="space-y-6 p-4">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageDescription')}
        actions={
          isAdmin ? (
            <Button type="button" onClick={handleAdd}>
              {t('addClass')}
            </Button>
          ) : undefined
        }
      />

      {pageError ? <Alert variant="error">{pageError}</Alert> : null}

      <div className="rounded-lg border border-border bg-card">
        {loading && classes.length === 0 ? <LoadingState /> : null}
        <Table>
          <THead>
            <TR>
              <TH>ID</TH>
              <TH>{t('className')}</TH>
              <TH>{t('grade')}</TH>
              <TH>{t('studentCount')}</TH>
              <TH>{t('createdAt')}</TH>
              {isAdmin ? <TH>{t('common:actions')}</TH> : null}
            </TR>
          </THead>
          <TBody>
            {classes.map((row) => (
              <TR key={row.id}>
                <TD>{row.id}</TD>
                <TD>{row.name}</TD>
                <TD>{row.grade}</TD>
                <TD>{row.student_count ?? 0}</TD>
                <TD>{row.created_at ? formatDate(row.created_at) : '-'}</TD>
                {isAdmin ? (
                  <TD>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleEdit(row)}
                      >
                        {t('common:edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          void handleDelete(row)
                        }}
                      >
                        {t('common:delete')}
                      </Button>
                    </div>
                  </TD>
                ) : null}
              </TR>
            ))}
            {!loading && classes.length === 0 ? (
              <TR>
                <TD colSpan={columnCount} className="text-center text-muted-foreground">
                  {t('common:empty')}
                </TD>
              </TR>
            ) : null}
          </TBody>
        </Table>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => {
          if (!next) setDialogOpen(false)
        }}
        title={isEdit ? t('editClass') : t('addClass')}
        onSubmit={() => {
          void handleSubmit()
        }}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
            >
              {t('common:cancel')}
            </Button>
            <Button type="submit" loading={saving}>
              {t('common:confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {dialogError ? <Alert variant="error">{dialogError}</Alert> : null}
          <FormField
            label={t('className')}
            required
            error={nameError}
          >
            <Input
              value={form.name}
              placeholder={t('classNamePlaceholder')}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
          </FormField>
          <FormField label={t('grade')} error={gradeError}>
            <InputNumber
              min={1}
              max={12}
              step={1}
              value={form.grade}
              onChange={(value) => {
                setForm((prev) => ({ ...prev, grade: value }))
                setGradeError(undefined)
              }}
            />
          </FormField>
        </div>
      </Dialog>
    </div>
  )
}
