import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Badge, Button, Card, FormField, Input, toast, type BadgeVariant } from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import { ROLE_LABEL_KEYS } from '@web/app/navigation'
import { getCurrentUser, updateProfile } from './api'

type PasswordErrorKey =
  | 'oldPasswordRequired'
  | 'newPasswordRequired'
  | 'passwordTooShort'
  | 'confirmPasswordRequired'
  | 'passwordMismatch'

interface PasswordErrors {
  old_password?: PasswordErrorKey
  new_password?: PasswordErrorKey
  confirm_password?: PasswordErrorKey
}

function roleBadgeVariant(role?: string): BadgeVariant {
  if (role === 'admin') return 'destructive'
  if (role === 'class_teacher') return 'warning'
  if (role === 'teacher') return 'success'
  return 'secondary'
}

export default function ProfilePage() {
  const { t } = useTranslation('auth')
  const userInfo = useAuthStore((s) => s.userInfo)

  const [form, setForm] = useState({ real_name: '', phone: '' })
  const [realNameError, setRealNameError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState(false)

  const [pwdForm, setPwdForm] = useState({
    old_password: '',
    new_password: '',
    confirm_password: '',
  })
  const [pwdErrors, setPwdErrors] = useState<PasswordErrors>({})
  const [changingPwd, setChangingPwd] = useState(false)

  useEffect(() => {
    let active = true
    const loadProfile = async () => {
      try {
        const me = await getCurrentUser()
        if (!active) return
        useAuthStore.getState().setUserInfo(me)
        setForm({ real_name: me.real_name ?? '', phone: me.phone ?? '' })
        setLoadError(false)
      } catch {
        // Interceptor already displayed the error toast once; keep cached userInfo visible.
        if (active) setLoadError(true)
      }
    }
    void loadProfile()
    return () => {
      active = false
    }
  }, [])

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    if (!form.real_name.trim()) {
      setRealNameError(true)
      return
    }
    setRealNameError(false)
    setSaving(true)
    try {
      const updated = await updateProfile({
        real_name: form.real_name,
        phone: form.phone,
      })
      useAuthStore.getState().setUserInfo(updated)
      setForm({
        real_name: updated.real_name ?? form.real_name,
        phone: updated.phone ?? form.phone,
      })
      toast.success(t('profileSaveSuccess'))
    } catch {
      // Global HTTP interceptor already toasted detail/requestFailed once.
    } finally {
      setSaving(false)
    }
  }

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (changingPwd) return

    const nextErrors: PasswordErrors = {}
    if (!pwdForm.old_password) nextErrors.old_password = 'oldPasswordRequired'
    if (!pwdForm.new_password) {
      nextErrors.new_password = 'newPasswordRequired'
    } else if (pwdForm.new_password.length < 6) {
      nextErrors.new_password = 'passwordTooShort'
    }
    if (!pwdForm.confirm_password) {
      nextErrors.confirm_password = 'confirmPasswordRequired'
    } else if (pwdForm.confirm_password !== pwdForm.new_password) {
      nextErrors.confirm_password = 'passwordMismatch'
    }

    setPwdErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setChangingPwd(true)
    try {
      await updateProfile({
        old_password: pwdForm.old_password,
        new_password: pwdForm.new_password,
      })
      toast.success(t('passwordChangeSuccess'))
      setPwdForm({ old_password: '', new_password: '', confirm_password: '' })
      setPwdErrors({})
    } catch {
      // Global HTTP interceptor already toasted backend detail (e.g. 旧密码错误) once.
    } finally {
      setChangingPwd(false)
    }
  }

  const roleKey = (userInfo?.role && ROLE_LABEL_KEYS[userInfo.role]) || 'layout:roleUnknown'

  return (
    <div className="space-y-4 p-4">
      <h1 className="text-xl font-semibold tracking-tight text-foreground">{t('pageTitle')}</h1>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Card title={t('basicInfo')}>
            <div className="divide-y divide-dashed divide-border">
              <div className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-muted-foreground">{t('common:username')}</span>
                <span className="text-foreground">{userInfo?.username ?? ''}</span>
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-muted-foreground">{t('layout:role')}</span>
                <Badge variant={roleBadgeVariant(userInfo?.role)}>{t(roleKey)}</Badge>
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-muted-foreground">{t('realName')}</span>
                <span className="text-foreground">{form.real_name}</span>
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-muted-foreground">{t('phone')}</span>
                <span className="text-foreground">{form.phone || t('phoneNotFilled')}</span>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-5 lg:col-span-8">
          <Card title={t('editProfileTitle')}>
            <form noValidate onSubmit={handleSaveProfile} className="space-y-4">
              {loadError ? <Alert variant="warning">{t('profileLoadFailed')}</Alert> : null}
              <FormField
                label={t('realName')}
                required
                error={realNameError ? t('realNameRequired') : undefined}
              >
                <Input
                  value={form.real_name}
                  placeholder={t('realNamePlaceholder')}
                  onChange={(event) => {
                    setForm((prev) => ({ ...prev, real_name: event.target.value }))
                    if (realNameError && event.target.value.trim()) setRealNameError(false)
                  }}
                  onBlur={() => {
                    if (!form.real_name.trim()) setRealNameError(true)
                  }}
                />
              </FormField>

              <FormField label={t('phone')}>
                <Input
                  value={form.phone}
                  placeholder={t('phonePlaceholder')}
                  maxLength={20}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, phone: event.target.value }))
                  }
                />
              </FormField>

              <div>
                <Button type="submit" loading={saving}>
                  {t('saveProfile')}
                </Button>
              </div>
            </form>
            <Alert variant="info" className="mt-4">
              {t('profileSyncHint')}
            </Alert>
          </Card>

          <Card title={t('common:changePassword')}>
            <form noValidate onSubmit={handleChangePassword} className="space-y-4">
              <FormField
                label={t('common:oldPassword')}
                required
                error={pwdErrors.old_password ? t(pwdErrors.old_password) : undefined}
              >
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={pwdForm.old_password}
                  placeholder={t('oldPasswordPlaceholder')}
                  onChange={(event) => {
                    const value = event.target.value
                    setPwdForm((prev) => ({ ...prev, old_password: value }))
                    if (pwdErrors.old_password && value) {
                      setPwdErrors((prev) => ({ ...prev, old_password: undefined }))
                    }
                  }}
                />
              </FormField>

              <FormField
                label={t('common:newPassword')}
                required
                error={pwdErrors.new_password ? t(pwdErrors.new_password) : undefined}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={pwdForm.new_password}
                  placeholder={t('newPasswordPlaceholder')}
                  onChange={(event) => {
                    const value = event.target.value
                    setPwdForm((prev) => ({ ...prev, new_password: value }))
                    if (pwdErrors.new_password) {
                      setPwdErrors((prev) => ({ ...prev, new_password: undefined }))
                    }
                  }}
                />
              </FormField>

              <FormField
                label={t('common:confirmPassword')}
                required
                error={pwdErrors.confirm_password ? t(pwdErrors.confirm_password) : undefined}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={pwdForm.confirm_password}
                  placeholder={t('confirmPasswordPlaceholder')}
                  onChange={(event) => {
                    const value = event.target.value
                    setPwdForm((prev) => ({ ...prev, confirm_password: value }))
                    if (pwdErrors.confirm_password) {
                      setPwdErrors((prev) => ({ ...prev, confirm_password: undefined }))
                    }
                  }}
                />
              </FormField>

              <div>
                <Button type="submit" loading={changingPwd}>
                  {t('common:changePassword')}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </div>
    </div>
  )
}
