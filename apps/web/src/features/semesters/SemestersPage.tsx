import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@teacher-desk/i18n'
import {
  Alert,
  Badge,
  Button,
  Dialog,
  Empty,
  FormField,
  Input,
  InputNumber,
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
import { useAuthStore } from '@web/app/authStore'
import {
  createSemester,
  deleteSemester,
  extractErrorDetail,
  initSemesters,
  listSemesters,
  updateSemester,
} from './api'
import type { Semester } from './types'
import { MAX_SEMESTER_YEAR, MIN_SEMESTER_YEAR, validateSemesterForm } from './validation'

interface SemesterFormState {
  name: string
  year: number | null
}

export default function SemestersPage() {
  const { t } = useTranslation('semesters')
  const { formatNumber, formatDateTime } = useFormatters()
  const isAdmin = useAuthStore((s) => s.isAdmin)

  const [semesters, setSemesters] = useState<Semester[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Semester | null>(null)
  const [form, setForm] = useState<SemesterFormState>({
    name: '',
    year: new Date().getFullYear(),
  })
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; year?: string }>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [mutating, setMutating] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const rows = await listSemesters()
        if (cancelled) return
        setSemesters(Array.isArray(rows) ? rows : [])
      } catch (err) {
        if (cancelled) return
        setError(extractErrorDetail(err, t('loadFailed')))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [t])

  const loadSemesters = useCallback(async () => {
    const rows = await listSemesters()
    setSemesters(Array.isArray(rows) ? rows : [])
  }, [])

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', year: new Date().getFullYear() })
    setFieldErrors({})
    setFormError(null)
    setDialogOpen(true)
  }

  const openEdit = (row: Semester) => {
    setEditing(row)
    setForm({ name: row.name, year: row.year })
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
    const check = validateSemesterForm(form)
    if (!check.valid) {
      setFieldErrors({
        name: check.field === 'name' ? t('semesterNameRequired') : undefined,
        year: check.field === 'year' ? t('yearInvalid') : undefined,
      })
      return
    }
    setFieldErrors({})
    const body = { name: form.name.trim(), year: form.year as number }
    setSubmitting(true)
    try {
      if (editing) {
        await updateSemester(editing.id, body)
        toast.success(t('semesterUpdated'))
      } else {
        await createSemester(body)
        toast.success(t('semesterCreated'))
      }
      setDialogOpen(false)
      await loadSemesters()
    } catch (err) {
      setFormError(extractErrorDetail(err, t('saveFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (row: Semester) => {
    const confirmed = await confirmDialog({
      title: t('common:info'),
      message: t('deleteSemesterConfirm'),
      confirmText: t('common:delete'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return
    setMutating(true)
    try {
      await deleteSemester(row.id)
      setError(null)
      toast.success(t('common:deleteSuccess'))
      await loadSemesters()
    } catch (err) {
      // Show backend detail (e.g. conduct score detail reference block) inline, once.
      setError(extractErrorDetail(err, t('common:operationFailed')))
    } finally {
      setMutating(false)
    }
  }

  const handleInit = async () => {
    const confirmed = await confirmDialog({
      title: t('initSemestersTitle'),
      message: t('initSemestersConfirm'),
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
    })
    if (!confirmed) return
    setMutating(true)
    try {
      const res = await initSemesters()
      setError(null)
      toast.success(t('initSuccess', { count: res.count }))
      await loadSemesters()
    } catch (err) {
      setError(extractErrorDetail(err, t('common:operationFailed')))
    } finally {
      setMutating(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageDescription')}
        actions={
          isAdmin ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={mutating}
                onClick={() => void handleInit()}
              >
                {t('initSemesters')}
              </Button>
              <Button type="button" onClick={openCreate}>
                {t('addSemester')}
              </Button>
            </>
          ) : undefined
        }
      />
      <Alert variant="info">{t('statusHint')}</Alert>
      {error ? <Alert variant="error">{error}</Alert> : null}

      {semesters.length === 0 && !loading ? (
        <Empty description={t('emptySemesters')} />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>{t('idLabel')}</TH>
              <TH>{t('semesterName')}</TH>
              <TH>{t('yearLabel')}</TH>
              <TH>{t('common:status')}</TH>
              <TH>{t('createdAtLabel')}</TH>
              {isAdmin ? <TH>{t('common:actions')}</TH> : null}
            </TR>
          </THead>
          <TBody>
            {semesters.map((row) => (
              <TR key={row.id}>
                <TD>{row.id}</TD>
                <TD>{row.name}</TD>
                <TD>{formatNumber(row.year, undefined, { useGrouping: false })}</TD>
                <TD>
                  <Badge variant={row.is_active ? 'success' : 'secondary'}>
                    {row.is_active ? t('activeLabel') : t('inactiveLabel')}
                  </Badge>
                </TD>
                <TD>{row.created_at ? formatDateTime(row.created_at) || '-' : '-'}</TD>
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
                        disabled={mutating}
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

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
        title={editing ? t('editSemester') : t('addSemester')}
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
          {formError ? <Alert variant="error">{formError}</Alert> : null}
          <FormField label={t('semesterName')} error={fieldErrors.name}>
            <Input
              value={form.name}
              placeholder={t('semesterNamePlaceholder')}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
          </FormField>
          <FormField label={t('yearLabel')} error={fieldErrors.year}>
            <InputNumber
              value={form.year}
              min={MIN_SEMESTER_YEAR}
              max={MAX_SEMESTER_YEAR}
              onChange={(value) => setForm((prev) => ({ ...prev, year: value }))}
            />
          </FormField>
        </div>
      </Dialog>
    </div>
  )
}
