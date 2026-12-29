import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@teacher-desk/i18n'
import { useAuthStore } from '@web/app/authStore'
import {
  Alert,
  Badge,
  Button,
  Dialog,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  toast,
} from '@teacher-desk/ui'
import {
  createTeacher,
  deleteTeacher,
  listSubjects,
  listTeachers,
  updateTeacher,
} from './api'
import {
  EMPLOYMENT_STATUS,
  type SubjectOption,
  type Teacher,
  type TeacherPayload,
  type TeacherQueryParams,
} from './types'

function extractErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: unknown }).response
  if (!response || typeof response !== 'object') return null
  const data = (response as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null
  const detail = (data as { detail?: unknown }).detail
  return typeof detail === 'string' && detail.trim() !== '' ? detail : null
}

function buildQueryParams(status: string, keyword: string): TeacherQueryParams {
  const params: TeacherQueryParams = {}
  if (status) params.employment_status = status
  if (keyword) params.keyword = keyword
  return params
}

const DEFAULT_FORM: TeacherPayload = {
  teacher_name: '',
  course: '',
  phone: '',
  employment_status: EMPLOYMENT_STATUS.EMPLOYED,
}

export default function TeachersPage() {
  const { t } = useTranslation('teachers')
  const { formatDateTime } = useFormatters()
  const isAdmin = useAuthStore((state) => state.isAdmin)

  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [subjects, setSubjects] = useState<SubjectOption[]>([])
  const [loading, setLoading] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)

  const [filterStatus, setFilterStatus] = useState('')
  const [filterKeyword, setFilterKeyword] = useState('')

  const [dialogOpen, setDialogOpen] = useState(false)
  const [isEdit, setIsEdit] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState<TeacherPayload>(DEFAULT_FORM)
  const [errors, setErrors] = useState<{
    teacher_name?: string
    employment_status?: string
  }>({})
  const [saving, setSaving] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)

  const loadTeachers = useCallback(
    async (status: string, keyword: string) => {
      setLoading(true)
      try {
        const data = await listTeachers(buildQueryParams(status, keyword))
        setTeachers(Array.isArray(data) ? data : [])
        setPageError(null)
      } catch (err) {
        setPageError(extractErrorDetail(err) ?? t('loadFailed'))
      } finally {
        setLoading(false)
      }
    },
    [t],
  )

  const loadSubjects = useCallback(async () => {
    try {
      const data = await listSubjects()
      setSubjects(Array.isArray(data) ? data : [])
    } catch {
      // Subject dropdown failure is non-blocking; global HTTP onError already toasts.
    }
  }, [])

  useEffect(() => {
    void loadTeachers('', '')
    void loadSubjects()
  }, [loadTeachers, loadSubjects])

  const handleStatusFilterChange = (next: string) => {
    setFilterStatus(next)
    void loadTeachers(next, filterKeyword)
  }

  const handleQuery = () => {
    void loadTeachers(filterStatus, filterKeyword)
  }

  const handleAdd = () => {
    setIsEdit(false)
    setEditingId(null)
    setForm({ ...DEFAULT_FORM })
    setErrors({})
    setDialogError(null)
    setDialogOpen(true)
  }

  const handleEdit = (row: Teacher) => {
    setIsEdit(true)
    setEditingId(row.id)
    setForm({
      teacher_name: row.teacher_name,
      course: row.course || '',
      phone: row.phone || '',
      employment_status: row.employment_status || EMPLOYMENT_STATUS.EMPLOYED,
    })
    setErrors({})
    setDialogError(null)
    setDialogOpen(true)
  }

  const handleToggleStatus = async (row: Teacher) => {
    const target =
      row.employment_status === EMPLOYMENT_STATUS.EMPLOYED
        ? EMPLOYMENT_STATUS.RESIGNED
        : EMPLOYMENT_STATUS.EMPLOYED
    const message =
      target === EMPLOYMENT_STATUS.RESIGNED
        ? t('confirmResignMessage', { name: row.teacher_name })
        : t('confirmRestoreMessage', { name: row.teacher_name })

    const confirmed = await confirmDialog({
      title: t('employmentStatus'),
      message,
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
    })
    if (!confirmed) return

    try {
      await updateTeacher(row.id, { employment_status: target })
      toast.success(t('statusUpdated'))
      await loadTeachers(filterStatus, filterKeyword)
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('statusUpdateFailed'))
    }
  }

  const handleDelete = async (row: Teacher) => {
    const confirmed = await confirmDialog({
      title: t('deleteTeacherTitle'),
      message: t('deleteConfirmMessage', { name: row.teacher_name }),
      confirmText: t('common:delete'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed) return

    try {
      await deleteTeacher(row.id)
      toast.success(t('deleteSuccess'))
      await loadTeachers(filterStatus, filterKeyword)
    } catch (err) {
      setPageError(extractErrorDetail(err) ?? t('deleteFailed'))
    }
  }

  const handleSubmit = async () => {
    if (saving) return
    const nextErrors: { teacher_name?: string; employment_status?: string } = {}
    if (!form.teacher_name.trim()) {
      nextErrors.teacher_name = t('teacherNameRequired')
    }
    if (!form.employment_status) {
      nextErrors.employment_status = t('employmentStatusRequired')
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSaving(true)
    setDialogError(null)
    const payload: TeacherPayload = { ...form }
    try {
      if (isEdit && editingId !== null) {
        await updateTeacher(editingId, payload)
        toast.success(t('updateSuccess'))
      } else {
        await createTeacher(payload)
        toast.success(t('createSuccess'))
      }
      setDialogOpen(false)
      await loadTeachers(filterStatus, filterKeyword)
    } catch (err) {
      setDialogError(extractErrorDetail(err) ?? t('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const columnCount = isAdmin ? 7 : 6

  return (
    <div className="space-y-6 p-4">
      <PageHeader
        title={t('pageTitle')}
        description={t('pageDescription')}
        actions={
          isAdmin ? (
            <Button type="button" onClick={handleAdd}>
              {t('addTeacher')}
            </Button>
          ) : undefined
        }
      />

      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-40">
            <Select
              aria-label={t('employmentStatus')}
              value={filterStatus}
              placeholder={t('statusFilterPlaceholder')}
              onChange={(e) => handleStatusFilterChange(e.target.value)}
            >
              <option value={EMPLOYMENT_STATUS.EMPLOYED}>
                {t('statusEmployed')}
              </option>
              <option value={EMPLOYMENT_STATUS.RESIGNED}>
                {t('statusResigned')}
              </option>
            </Select>
          </div>
          <div className="w-56">
            <Input
              value={filterKeyword}
              placeholder={t('keywordPlaceholder')}
              onChange={(e) => setFilterKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleQuery()
                }
              }}
            />
          </div>
          <Button type="button" onClick={handleQuery}>
            {t('query')}
          </Button>
        </div>
      </div>

      {pageError ? <Alert variant="error">{pageError}</Alert> : null}

      <div className="rounded-lg border border-border bg-card">
        {loading && teachers.length === 0 ? <LoadingState /> : null}
        <Table>
          <THead>
            <TR>
              <TH>ID</TH>
              <TH>{t('teacherName')}</TH>
              <TH>{t('course')}</TH>
              <TH>{t('phoneLabel')}</TH>
              <TH>{t('employmentStatus')}</TH>
              <TH>{t('createdAt')}</TH>
              {isAdmin ? <TH>{t('common:actions')}</TH> : null}
            </TR>
          </THead>
          <TBody>
            {teachers.map((row) => {
              const employed =
                row.employment_status === EMPLOYMENT_STATUS.EMPLOYED
              return (
                <TR key={row.id}>
                  <TD>{row.id}</TD>
                  <TD>{row.teacher_name}</TD>
                  <TD>{row.course || '-'}</TD>
                  <TD>{row.phone || '-'}</TD>
                  <TD>
                    <Badge variant={employed ? 'success' : 'secondary'}>
                      {employed ? t('statusEmployed') : t('statusResigned')}
                    </Badge>
                  </TD>
                  <TD>
                    {row.created_at ? formatDateTime(row.created_at) : '-'}
                  </TD>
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
                          variant={employed ? 'secondary' : 'default'}
                          onClick={() => {
                            void handleToggleStatus(row)
                          }}
                        >
                          {employed ? t('setResigned') : t('restoreEmployed')}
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
              )
            })}
            {!loading && teachers.length === 0 ? (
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
        title={isEdit ? t('editTeacher') : t('addTeacher')}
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
            label={t('teacherName')}
            required
            error={errors.teacher_name}
          >
            <Input
              value={form.teacher_name}
              placeholder={t('teacherNamePlaceholder')}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, teacher_name: e.target.value }))
              }
            />
          </FormField>

          <FormField label={t('course')}>
            <Select
              value={form.course}
              placeholder={t('coursePlaceholder')}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, course: e.target.value }))
              }
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label={t('phoneLabel')}>
            <Input
              value={form.phone}
              placeholder={t('phonePlaceholder')}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, phone: e.target.value }))
              }
            />
          </FormField>

          <FormField
            label={t('employmentStatus')}
            required
            error={errors.employment_status}
          >
            <Select
              value={form.employment_status}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  employment_status: e.target.value,
                }))
              }
            >
              <option value={EMPLOYMENT_STATUS.EMPLOYED}>
                {t('statusEmployed')}
              </option>
              <option value={EMPLOYMENT_STATUS.RESIGNED}>
                {t('statusResigned')}
              </option>
            </Select>
          </FormField>
        </div>
      </Dialog>
    </div>
  )
}
