import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  Empty,
  FormField,
  Input,
  Label,
  LoadingState,
  PageHeader,
  RadioGroup,
  Select,
  Switch,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirmDialog,
  toast,
  type BadgeVariant,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import { ROLE_LABEL_KEYS } from '@web/app/navigation'
import { createUser, deleteUser, listClasses, listUsers, resetUserPassword, updateUser } from './api'
import type {
  ClassOption,
  ManagedUser,
  UserCreatePayload,
  UserFormErrors,
  UserFormValues,
  UserUpdatePayload,
} from './types'
import { validateUserForm } from './validation'
import { copyText, readErrorDetail } from './utils'

const ROLE_BADGE_VARIANTS: Record<string, BadgeVariant> = {
  admin: 'destructive',
  class_teacher: 'warning',
  teacher: 'success',
}

const EMPTY_FORM: UserFormValues = {
  username: '',
  password: '',
  real_name: '',
  role: 'teacher',
  class_id: null,
  is_active: true,
}

export default function UsersPage() {
  const { t } = useTranslation('users')
  const isAdmin = useAuthStore((s) => s.isAdmin)

  const [users, setUsers] = useState<ManagedUser[]>([])
  const [classes, setClasses] = useState<ClassOption[]>([])
  const [loading, setLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [listFailed, setListFailed] = useState(false)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [isEdit, setIsEdit] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [originalClassId, setOriginalClassId] = useState<number | null>(null)
  const [form, setForm] = useState<UserFormValues>(EMPTY_FORM)
  const [formErrors, setFormErrors] = useState<UserFormErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const [resetResultOpen, setResetResultOpen] = useState(false)
  const [resetPasswordValue, setResetPasswordValue] = useState('')
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const loadUsers = useCallback(async () => {
    setLoading(true)
    try {
      const data = await listUsers()
      if (!mountedRef.current) return
      setUsers(Array.isArray(data) ? data : [])
      setListFailed(false)
      setListError(null)
    } catch (err) {
      if (!mountedRef.current) return
      setListFailed(true)
      setListError(readErrorDetail(err))
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadUsers()
    let active = true
    const loadClassOptions = async () => {
      try {
        const data = await listClasses()
        if (active && Array.isArray(data)) setClasses(data)
      } catch {
        // Global interceptor already surfaced the error toast; class dropdown stays empty.
      }
    }
    void loadClassOptions()
    return () => {
      active = false
    }
  }, [loadUsers])

  const handleAdd = () => {
    if (!isAdmin) return
    setIsEdit(false)
    setEditingId(null)
    setOriginalClassId(null)
    setForm({ ...EMPTY_FORM })
    setFormErrors({})
    setSubmitError(null)
    setDialogOpen(true)
  }

  const handleEdit = (row: ManagedUser) => {
    if (!isAdmin) return
    setIsEdit(true)
    setEditingId(row.id)
    setOriginalClassId(row.class_id ?? null)
    setForm({
      username: row.username,
      password: '',
      real_name: row.real_name,
      role: row.role,
      class_id: row.class_id ?? null,
      is_active: Boolean(row.is_active),
    })
    setFormErrors({})
    setSubmitError(null)
    setDialogOpen(true)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting || !isAdmin) return

    const errors = validateUserForm(form, isEdit)
    setFormErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    setSubmitError(null)
    try {
      if (isEdit) {
        if (editingId === null) return
        const payload: UserUpdatePayload = {
          real_name: form.real_name,
          role: form.role,
          class_id: form.class_id,
          is_active: form.is_active,
        }
        if (form.password) payload.password = form.password
        await updateUser(editingId, payload)
        if (!mountedRef.current) return
        toast.success(t('updateSuccess'))
      } else {
        const payload: UserCreatePayload = {
          username: form.username,
          password: form.password,
          real_name: form.real_name,
          role: form.role,
          class_id: form.class_id,
        }
        await createUser(payload)
        if (!mountedRef.current) return
        toast.success(t('createSuccess'))
      }
      setDialogOpen(false)
      void loadUsers()
    } catch (err) {
      // Global interceptor already toasted backend detail once; also surface inline message in dialog.
      if (mountedRef.current) {
        setSubmitError(readErrorDetail(err) ?? t('common:operationFailed'))
      }
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }

  const handleResetPassword = async (row: ManagedUser) => {
    if (!isAdmin) return
    const confirmed = await confirmDialog({
      title: t('resetPassword'),
      message: t('resetPasswordConfirm', { name: row.real_name, username: row.username }),
      confirmText: t('common:reset'),
      cancelText: t('common:cancel'),
    })
    if (!confirmed || !mountedRef.current) return

    try {
      const res = await resetUserPassword(row.id)
      if (!mountedRef.current) return
      setResetPasswordValue(res.new_password)
      setCopied(false)
      setCopyFailed(false)
      setResetResultOpen(true)
    } catch {
      // Global interceptor already surfaced detail/forbidden message once.
    }
  }

  const handleCopyPassword = async () => {
    const ok = await copyText(resetPasswordValue)
    if (!mountedRef.current) return
    if (ok) {
      setCopied(true)
      setCopyFailed(false)
      toast.success(t('common:copied'))
    } else {
      setCopyFailed(true)
    }
  }

  const handleDelete = async (row: ManagedUser) => {
    if (!isAdmin) return
    const confirmed = await confirmDialog({
      title: t('common:info'),
      message: t('deleteUserConfirm'),
      confirmText: t('common:confirm'),
      cancelText: t('common:cancel'),
      danger: true,
    })
    if (!confirmed || !mountedRef.current) return

    try {
      await deleteUser(row.id)
      if (!mountedRef.current) return
      toast.success(t('common:deleteSuccess'))
      void loadUsers()
    } catch {
      // Global interceptor already surfaced detail once; reload list to stay consistent.
      void loadUsers()
    }
  }

  const classClearLocked = isEdit && originalClassId !== null

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title={t('pageTitle')}
        actions={
          isAdmin ? (
            <Button type="button" onClick={handleAdd}>
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
              {t('addUser')}
            </Button>
          ) : undefined
        }
      />

      {listFailed ? (
        <Alert variant="error" title={t('loadUsersFailed')}>
          {listError ?? undefined}
        </Alert>
      ) : null}

      <Card noPadding>
        {loading && users.length === 0 ? (
          <div className="p-4">
            <LoadingState />
          </div>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>ID</TH>
                <TH>{t('common:username')}</TH>
                <TH>{t('realName')}</TH>
                <TH>{t('layout:role')}</TH>
                <TH>{t('common:status')}</TH>
                <TH>{t('common:actions')}</TH>
              </TR>
            </THead>
            <TBody>
              {users.length === 0 ? (
                <TR>
                  <TD colSpan={6}>
                    <Empty />
                  </TD>
                </TR>
              ) : (
                users.map((row) => (
                  <TR key={row.id}>
                    <TD>{row.id}</TD>
                    <TD>{row.username}</TD>
                    <TD>{row.real_name}</TD>
                    <TD>
                      <Badge variant={ROLE_BADGE_VARIANTS[row.role] ?? 'secondary'}>
                        {t(ROLE_LABEL_KEYS[row.role] ?? 'layout:roleUnknown')}
                      </Badge>
                    </TD>
                    <TD>
                      <Badge variant={row.is_active ? 'success' : 'secondary'}>
                        {row.is_active ? t('activeStatus') : t('inactiveStatus')}
                      </Badge>
                    </TD>
                    <TD>
                      {isAdmin ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => handleEdit(row)}>
                            {t('common:edit')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleResetPassword(row)}
                          >
                            {t('resetPassword')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => void handleDelete(row)}
                          >
                            {t('common:delete')}
                          </Button>
                        </div>
                      ) : null}
                    </TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        )}
      </Card>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) {
            setFormErrors({})
            setSubmitError(null)
          }
        }}
        title={isEdit ? t('editUserTitle') : t('addUserTitle')}
        onSubmit={handleSubmit}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" loading={submitting}>
              {t('common:confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert variant="error">{submitError}</Alert> : null}

          <FormField label={t('common:username')} required error={formErrors.username ? t(formErrors.username) : undefined}>
            <Input
              value={form.username}
              disabled={isEdit}
              onChange={(event) => {
                const value = event.target.value
                setForm((prev) => ({ ...prev, username: value }))
                if (formErrors.username && value.trim()) setFormErrors((prev) => ({ ...prev, username: undefined }))
              }}
            />
          </FormField>

          {isEdit ? (
            <FormField
              label={t('common:newPassword')}
              error={formErrors.password ? t(formErrors.password) : undefined}
            >
              <Input
                type="password"
                placeholder={t('editPasswordPlaceholder')}
                value={form.password}
                onChange={(event) => {
                  const value = event.target.value
                  setForm((prev) => ({ ...prev, password: value }))
                  if (formErrors.password) setFormErrors((prev) => ({ ...prev, password: undefined }))
                }}
              />
            </FormField>
          ) : (
            <FormField
              label={t('common:password')}
              required
              error={formErrors.password ? t(formErrors.password) : undefined}
            >
              <Input
                type="password"
                placeholder={t('passwordPlaceholder')}
                value={form.password}
                onChange={(event) => {
                  const value = event.target.value
                  setForm((prev) => ({ ...prev, password: value }))
                  if (formErrors.password) setFormErrors((prev) => ({ ...prev, password: undefined }))
                }}
              />
            </FormField>
          )}

          <FormField
            label={t('realName')}
            required
            error={formErrors.real_name ? t(formErrors.real_name) : undefined}
          >
            <Input
              value={form.real_name}
              onChange={(event) => {
                const value = event.target.value
                setForm((prev) => ({ ...prev, real_name: value }))
                if (formErrors.real_name && value.trim()) setFormErrors((prev) => ({ ...prev, real_name: undefined }))
              }}
            />
          </FormField>

          <FormField
            label={t('layout:role')}
            required
            error={formErrors.role ? t(formErrors.role) : undefined}
          >
            <RadioGroup
              aria-label={t('layout:role')}
              value={form.role}
              onValueChange={(value) => setForm((prev) => ({ ...prev, role: value }))}
              options={[
                { value: 'admin', label: t('layout:roleAdmin') },
                { value: 'class_teacher', label: t('layout:roleClassTeacher') },
                { value: 'teacher', label: t('layout:roleTeacher') },
              ]}
            />
          </FormField>

          <FormField label={t('classLabel')} hint={classClearLocked ? t('classClearHint') : undefined}>
            <Select
              value={form.class_id === null || form.class_id === undefined ? '' : String(form.class_id)}
              placeholder={classClearLocked ? undefined : t('classPlaceholder')}
              onChange={(event) => {
                const raw = event.target.value
                setForm((prev) => ({
                  ...prev,
                  class_id: raw === '' ? null : Number(raw),
                }))
              }}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormField>

          {isEdit ? (
            <div className="flex items-center gap-3">
              <Switch
                id="user-is-active-switch"
                checked={form.is_active}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, is_active: checked }))}
                aria-label={t('common:status')}
              />
              <Label htmlFor="user-is-active-switch">{t('common:status')}</Label>
            </div>
          ) : null}
        </div>
      </Dialog>

      <Dialog
        open={resetResultOpen}
        onOpenChange={(open) => {
          setResetResultOpen(open)
          if (!open) {
            setCopied(false)
            setCopyFailed(false)
          }
        }}
        title={t('resetSuccessTitle')}
        footer={
          <Button type="button" onClick={() => setResetResultOpen(false)}>
            {t('notedButton')}
          </Button>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t('resetSuccessHint')}</p>
          <div className="space-y-2">
            <Label>{t('common:newPassword')}</Label>
            <div className="flex items-center gap-2">
              <code className="flex-1 select-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-base tracking-wider text-foreground">
                {resetPasswordValue}
              </code>
              <Button type="button" variant="outline" onClick={() => void handleCopyPassword()}>
                {copied ? t('common:copied') : t('common:copy')}
              </Button>
            </div>
            {copyFailed ? <p className="text-xs text-destructive">{t('copyFailed')}</p> : null}
          </div>
        </div>
      </Dialog>
    </div>
  )
}
