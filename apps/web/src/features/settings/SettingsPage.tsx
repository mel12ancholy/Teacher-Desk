import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@teacher-desk/i18n'
import {
  Alert,
  Button,
  Card,
  Dialog,
  FileUpload,
  FormField,
  Input,
  PageHeader,
  Switch,
  Textarea,
  toast,
} from '@teacher-desk/ui'
import { useAuthStore } from '@web/app/authStore'
import {
  batchUpdateSettings,
  extractErrorDetail,
  getAllSettings,
  getBingBackground,
} from './api'
import {
  DEFAULT_SETTINGS_FORM,
  settingsRowsToForm,
  toBatchSettingsPayload,
  validateImageFile,
  readFileAsDataUrl,
  type SettingsFormValues,
} from './validation'

type UploadTarget = 'system_logo' | 'login_background'

const VALID_SETTING_KEYS = [
  'system_name',
  'system_intro',
  'system_logo',
  'login_background',
  'copyright',
  'use_bing_background',
] as const

type SettingKey = (typeof VALID_SETTING_KEYS)[number]

const VALID_SETTING_KEY_SET: ReadonlySet<string> = new Set<string>(VALID_SETTING_KEYS)

function pickRefreshedValue(
  key: SettingKey,
  refreshed: Record<string, unknown> | null | undefined,
  fallback: string | boolean,
): string | boolean {
  if (!refreshed) return fallback
  const value = refreshed[key]
  if (key === 'use_bing_background') {
    return typeof value === 'boolean' ? value : fallback
  }
  if (typeof value !== 'string') return fallback
  if ((key === 'system_name' || key === 'system_intro') && value.trim() === '') return fallback
  return value
}

export default function SettingsPage() {
  const { t } = useTranslation('settings')
  const { formatNumber } = useFormatters()
  const isAdmin = useAuthStore((s) => s.isAdmin)

  const [form, setForm] = useState<SettingsFormValues>({ ...DEFAULT_SETTINGS_FORM })
  const [originalForm, setOriginalForm] = useState<SettingsFormValues>({
    ...DEFAULT_SETTINGS_FORM,
  })
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const [partialNotice, setPartialNotice] = useState<string | null>(null)
  const [systemNameError, setSystemNameError] = useState<string | null>(null)

  const [bingUrl, setBingUrl] = useState('')
  const [bingRefreshNonce, setBingRefreshNonce] = useState(0)

  const [uploadTarget, setUploadTarget] = useState<UploadTarget | null>(null)
  const [uploadUrl, setUploadUrl] = useState('')
  const [uploadError, setUploadError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const rows = await getAllSettings()
        if (cancelled) return
        const next = settingsRowsToForm(Array.isArray(rows) ? rows : [])
        setForm(next)
        setOriginalForm(next)
      } catch (err) {
        if (!cancelled) {
          setPageError(extractErrorDetail(err, t('loadSettingsFailed')))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isAdmin, t])

  useEffect(() => {
    if (!isAdmin || !form.use_bing_background) return
    let cancelled = false
    getBingBackground()
      .then((res) => {
        if (cancelled) return
        setBingUrl(res && typeof res.url === 'string' ? res.url : '')
      })
      .catch(() => {
        if (!cancelled) setBingUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [isAdmin, form.use_bing_background, bingRefreshNonce])

  if (!isAdmin) {
    return (
      <div className="space-y-4">
        <PageHeader title={t('pageTitle')} description={t('pageDescription')} />
        <Alert variant="info">{t('common:noPermission')}</Alert>
      </div>
    )
  }

  const previewBackground =
    form.use_bing_background && bingUrl ? bingUrl : form.login_background

  const handleSave = async () => {
    if (form.system_name.trim() === '') {
      setSystemNameError(t('systemNameRequired'))
      return
    }
    setSystemNameError(null)
    setSaving(true)
    setPageError(null)
    setPartialNotice(null)
    try {
      const res = await batchUpdateSettings(toBatchSettingsPayload(form))
      // Defensive against partial or malformed responses: only trust valid unique keys in res.updated.
      // Backend upserts + seeds defaults; it never requires manual DB inserts.
      const rawUpdated: unknown = res?.updated
      const updatedKeys: SettingKey[] = Array.isArray(rawUpdated)
        ? ([...new Set(rawUpdated.filter((k): k is string => typeof k === 'string' && VALID_SETTING_KEY_SET.has(k)))] as SettingKey[])
        : []
      const updatedKeySet = new Set<string>(updatedKeys)
      const updatedCount = updatedKeys.length
      const totalCount = VALID_SETTING_KEYS.length

      if (updatedCount > 0) {
        // Real store refresh for persisted keys: syncs systemSettings, localStorage and document.title/sidebar.
        await useAuthStore.getState().fetchSystemSettings()
      }
      const refreshed = useAuthStore.getState().systemSettings

      // Only updated keys are backfilled from refreshed server state; unsaved keys keep the user's
      // current input in `form` and keep their pre-save baseline in `originalForm` (so Reset restores
      // the last known persisted baseline while letting the user retry unsaved input directly).
      const nextForm: SettingsFormValues = { ...form }
      const nextOriginal: SettingsFormValues = { ...originalForm }
      for (const key of VALID_SETTING_KEYS) {
        if (!updatedKeySet.has(key)) continue
        const nextValue = pickRefreshedValue(key, refreshed, form[key])
        if (key === 'use_bing_background') {
          const boolValue = Boolean(nextValue)
          nextForm[key] = boolValue
          nextOriginal[key] = boolValue
        } else {
          const strValue = String(nextValue)
          nextForm[key] = strValue
          nextOriginal[key] = strValue
        }
      }
      setForm(nextForm)
      setOriginalForm(nextOriginal)

      if (updatedCount === totalCount) {
        setPartialNotice(null)
        toast.success(t('settingsSaved'))
      } else if (updatedCount === 0) {
        setPartialNotice(t('saveFailedKeepInput'))
      } else {
        setPartialNotice(t('savePartialNotice', { count: updatedCount, total: totalCount }))
      }
    } catch (err) {
      setPageError(extractErrorDetail(err, t('saveSettingsFailed')))
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    setForm({ ...originalForm })
    setPageError(null)
    setPartialNotice(null)
    setSystemNameError(null)
  }

  const openUpload = (target: UploadTarget) => {
    setUploadTarget(target)
    setUploadUrl(form[target])
    setUploadError(null)
  }

  const closeUpload = () => {
    setUploadTarget(null)
    setUploadUrl('')
    setUploadError(null)
  }

  const handleFileSelect = async (file: File) => {
    setUploadError(null)
    const check = validateImageFile(file)
    if (!check.ok) {
      if (check.reason === 'type') {
        setUploadError(t('imageTypeInvalid'))
      } else {
        const sizeMb = formatNumber(file.size / (1024 * 1024), undefined, {
          maximumFractionDigits: 2,
        })
        setUploadError(t('imageSizeExceeded', { sizeMb }))
      }
      return
    }
    try {
      const dataUrl = await readFileAsDataUrl(file)
      setUploadUrl(dataUrl)
      setUploadError(null)
    } catch {
      setUploadError(t('imageReadFailed'))
    }
  }

  const handleConfirmUpload = () => {
    const value = uploadUrl.trim()
    if (!value || !uploadTarget) {
      toast.warning(t('imageUrlOrFileRequired'))
      return
    }
    const target = uploadTarget
    setForm((prev) => ({ ...prev, [target]: value }))
    closeUpload()
    toast.success(t('imageAdded'))
  }

  return (
    <div className="space-y-4" aria-busy={loading || undefined}>
      <PageHeader title={t('pageTitle')} description={t('pageDescription')} />
      {pageError ? <Alert variant="error">{pageError}</Alert> : null}
      {partialNotice ? <Alert variant="warning">{partialNotice}</Alert> : null}

      <Card title={t('pageTitle')}>
        <div className="max-w-2xl space-y-5">
          <FormField label={t('systemName')} error={systemNameError ?? undefined}>
            <Input
              value={form.system_name}
              placeholder={t('systemNamePlaceholder')}
              onChange={(e) => {
                const value = e.target.value
                setForm((prev) => ({ ...prev, system_name: value }))
                if (systemNameError && value.trim() !== '') setSystemNameError(null)
              }}
            />
          </FormField>

          <FormField label={t('systemIntro')}>
            <Textarea
              rows={3}
              value={form.system_intro}
              placeholder={t('systemIntroPlaceholder')}
              onChange={(e) => setForm((prev) => ({ ...prev, system_intro: e.target.value }))}
            />
          </FormField>

          <div className="space-y-2">
            <FormField label={t('systemLogo')} hint={t('logoTip')}>
              <Input
                value={form.system_logo}
                placeholder={t('logoUrlPlaceholder')}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, system_logo: e.target.value }))
                }
              />
            </FormField>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                aria-label={t('uploadLogoLabel')}
                onClick={() => openUpload('system_logo')}
              >
                {t('common:upload')}
              </Button>
              {form.system_logo ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForm((prev) => ({ ...prev, system_logo: '' }))}
                >
                  {t('clearLogo')}
                </Button>
              ) : null}
            </div>
            {form.system_logo ? (
              <img
                src={form.system_logo}
                alt={t('systemLogo')}
                className="h-12 rounded border border-border bg-muted object-contain p-1"
              />
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-foreground">{t('bingDailyImage')}</span>
              <Switch
                checked={form.use_bing_background}
                aria-label={t('bingDailyImage')}
                onCheckedChange={(next) =>
                  setForm((prev) => ({ ...prev, use_bing_background: next }))
                }
              />
              <span className="text-xs text-muted-foreground">
                {form.use_bing_background ? t('enableLabel') : t('disableLabel')}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{t('bingTip')}</p>
            {form.use_bing_background ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setBingRefreshNonce((n) => n + 1)}
              >
                {t('refreshBingPreview')}
              </Button>
            ) : null}
          </div>

          <div className="space-y-2">
            <FormField
              label={t('loginBackground')}
              hint={form.use_bing_background ? t('bingOverrideTip') : t('backgroundTip')}
            >
              <Input
                value={form.login_background}
                disabled={form.use_bing_background}
                placeholder={t('backgroundUrlPlaceholder')}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, login_background: e.target.value }))
                }
              />
            </FormField>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                aria-label={t('uploadBackgroundLabel')}
                disabled={form.use_bing_background}
                onClick={() => openUpload('login_background')}
              >
                {t('common:upload')}
              </Button>
              {form.login_background && !form.use_bing_background ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setForm((prev) => ({ ...prev, login_background: '' }))
                  }
                >
                  {t('clearBackground')}
                </Button>
              ) : null}
            </div>
            {form.login_background && !form.use_bing_background ? (
              <img
                src={form.login_background}
                alt={t('loginBackground')}
                className="h-28 rounded border border-border object-cover"
              />
            ) : null}
          </div>

          <FormField label={t('copyrightLabel')}>
            <Input
              value={form.copyright}
              placeholder={t('copyrightPlaceholder')}
              onChange={(e) => setForm((prev) => ({ ...prev, copyright: e.target.value }))}
            />
          </FormField>

          <div className="flex items-center gap-2 pt-2">
            <Button type="button" loading={saving} onClick={() => void handleSave()}>
              {t('saveSettings')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={handleReset}
            >
              {t('common:reset')}
            </Button>
          </div>
        </div>
      </Card>

      <Card title={t('loginPreview')}>
        <div
          data-testid="login-preview"
          className="relative flex min-h-72 flex-col justify-between rounded-lg bg-muted bg-cover bg-center p-6"
          style={{
            backgroundImage: previewBackground ? `url(${previewBackground})` : undefined,
          }}
        >
          <div className="mx-auto w-full max-w-sm space-y-3 rounded-md bg-white/90 p-6 text-center shadow-md">
            {form.system_logo ? (
              <img
                src={form.system_logo}
                alt={t('systemLogo')}
                className="mx-auto h-10 object-contain"
              />
            ) : null}
            <h2 className="text-lg font-semibold text-slate-900">{form.system_name}</h2>
            <p className="text-xs text-slate-600">{form.system_intro}</p>
            <Input
              placeholder={t('common:username')}
              disabled
              readOnly
              tabIndex={-1}
            />
            <Input
              type="password"
              placeholder={t('common:password')}
              disabled
              readOnly
              tabIndex={-1}
            />
            <Button type="button" className="w-full" disabled>
              {t('previewLoginButton')}
            </Button>
          </div>
          <div className="mt-4 text-center text-xs text-white drop-shadow">{form.copyright}</div>
        </div>
      </Card>

      <Dialog
        open={uploadTarget !== null}
        onOpenChange={(open) => {
          if (!open) closeUpload()
        }}
        title={t('uploadImageTitle')}
        footer={
          <>
            <Button type="button" variant="outline" onClick={closeUpload}>
              {t('common:cancel')}
            </Button>
            <Button type="button" onClick={handleConfirmUpload}>
              {t('common:confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {uploadError ? <Alert variant="error">{uploadError}</Alert> : null}
          <FormField label={t('imageUrlLabel')}>
            <Input
              value={uploadUrl}
              placeholder={t('imageUrlPlaceholder')}
              onChange={(e) => {
                setUploadUrl(e.target.value)
                setUploadError(null)
              }}
            />
          </FormField>
          <div className="space-y-1.5">
            <div className="text-sm font-medium text-foreground">{t('orUploadFileLabel')}</div>
            <FileUpload
              accept="image/*"
              buttonText={t('chooseImageFile')}
              hint={t('fileUploadHint')}
              onFileSelect={(file) => void handleFileSelect(file)}
            />
          </div>
        </div>
      </Dialog>
    </div>
  )
}
