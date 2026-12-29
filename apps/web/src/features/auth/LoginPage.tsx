import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Info, Lock, User } from 'lucide-react'
import { Alert, Button, Input, toast } from '@teacher-desk/ui'
import { useAuthStore, type SystemSettings } from '@web/app/authStore'
import {
  DEFAULT_BING_BACKGROUND_URL,
  getBingBackground,
  getErrorDetail,
  getPublicSettings,
} from './api'

type LoginFieldErrorKey = 'usernameRequired' | 'passwordRequired'

export default function LoginPage() {
  const { t } = useTranslation('auth')
  const navigate = useNavigate()

  const [settings, setSettings] = useState<SystemSettings>(() => ({
    system_name: '',
    system_logo: '',
    system_intro: '',
    login_background: '',
    copyright: '',
    use_bing_background: true,
    ...(useAuthStore.getState().systemSettings ?? {}),
  }))
  const [bingBackground, setBingBackground] = useState('')

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{
    username?: LoginFieldErrorKey
    password?: LoginFieldErrorKey
  }>({})
  const [loginErrorDetail, setLoginErrorDetail] = useState<string | null>(null)
  const [loginFailedVisible, setLoginFailedVisible] = useState(false)

  useEffect(() => {
    let active = true

    const loadPublicSettings = async () => {
      try {
        const publicSettings = await getPublicSettings()
        if (!active || !publicSettings || typeof publicSettings !== 'object') return
        setSettings((prev) => ({ ...prev, ...publicSettings }))
        if (
          typeof publicSettings.system_name === 'string' &&
          publicSettings.system_name.trim() !== '' &&
          typeof document !== 'undefined'
        ) {
          document.title = publicSettings.system_name
        }
      } catch {
        // Global apiClient interceptor already surfaced the error toast once; keep cached/default settings.
      }
    }

    const loadBingBackground = async () => {
      try {
        const res = await getBingBackground()
        if (!active) return
        if (res && typeof res.url === 'string' && res.url.trim() !== '') {
          setBingBackground(res.url)
        }
      } catch {
        // Legacy Login.vue falls back to the built-in Bing daily wallpaper URL on fetch failure.
        if (active) setBingBackground(DEFAULT_BING_BACKGROUND_URL)
      }
    }

    void Promise.all([loadPublicSettings(), loadBingBackground()])

    return () => {
      active = false
    }
  }, [])

  const useBing = Boolean(settings.use_bing_background && bingBackground)
  const activeBackgroundUrl = useBing ? bingBackground : (settings.login_background ?? '')
  const hasBackgroundImage = Boolean(activeBackgroundUrl)
  const backgroundStyle: CSSProperties = hasBackgroundImage
    ? {
        backgroundImage: `url(${activeBackgroundUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }
    : {}

  const systemName = settings.system_name || t('defaultSystemName')
  const systemIntro = settings.system_intro || t('defaultSystemIntro')
  const copyright = settings.copyright || t('defaultCopyright')

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading) return

    const nextErrors: { username?: LoginFieldErrorKey; password?: LoginFieldErrorKey } = {}
    if (!username.trim()) nextErrors.username = 'usernameRequired'
    if (!password) nextErrors.password = 'passwordRequired'
    setFieldErrors(nextErrors)
    setLoginFailedVisible(false)
    setLoginErrorDetail(null)

    if (nextErrors.username || nextErrors.password) return

    setLoading(true)
    try {
      await useAuthStore.getState().login(username, password)
      toast.success(t('loginSuccess'))
      navigate('/', { replace: true })
    } catch (err) {
      // Global interceptor already toasts detail once; render inline Alert on card without a second toast.
      setLoginErrorDetail(getErrorDetail(err))
      setLoginFailedVisible(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      data-testid="login-container"
      className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-gradient-to-br from-primary/15 via-background to-accent/60 p-4"
      style={backgroundStyle}
    >
      <div className="relative z-10 w-full max-w-[400px] rounded-2xl border border-border bg-card/95 p-8 text-card-foreground shadow-xl backdrop-blur">
        <div className="mb-7 text-center">
          {settings.system_logo ? (
            <div className="mb-3 flex justify-center">
              <img
                src={settings.system_logo}
                alt={t('logoAlt')}
                className="max-h-[60px] max-w-[200px] object-contain"
              />
            </div>
          ) : null}
          <h1 className="mb-2 text-2xl font-bold text-foreground">{systemName}</h1>
          <p className="text-sm text-muted-foreground">{systemIntro}</p>
        </div>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <div className="relative">
              <User
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="login-username"
                aria-label={t('common:username')}
                className="h-10 pl-9"
                placeholder={t('usernamePlaceholder')}
                autoComplete="username"
                value={username}
                aria-invalid={Boolean(fieldErrors.username)}
                onChange={(event) => {
                  setUsername(event.target.value)
                  if (fieldErrors.username) setFieldErrors((prev) => ({ ...prev, username: undefined }))
                }}
                onBlur={() => {
                  if (!username.trim()) setFieldErrors((prev) => ({ ...prev, username: 'usernameRequired' }))
                }}
              />
            </div>
            {fieldErrors.username ? (
              <p role="alert" className="text-xs text-destructive">
                {t(fieldErrors.username)}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                aria-label={t('common:password')}
                className="h-10 pl-9 pr-10"
                placeholder={t('passwordPlaceholder')}
                autoComplete="current-password"
                value={password}
                aria-invalid={Boolean(fieldErrors.password)}
                onChange={(event) => {
                  setPassword(event.target.value)
                  if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }))
                }}
                onBlur={() => {
                  if (!password) setFieldErrors((prev) => ({ ...prev, password: 'passwordRequired' }))
                }}
              />
              <button
                type="button"
                aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {fieldErrors.password ? (
              <p role="alert" className="text-xs text-destructive">
                {t(fieldErrors.password)}
              </p>
            ) : null}
          </div>

          {loginFailedVisible ? (
            <Alert variant="error" title={t('loginFailed')}>
              {loginErrorDetail ?? undefined}
            </Alert>
          ) : null}

          <Button type="submit" size="lg" className="w-full" loading={loading}>
            {loading ? t('signingIn') : t('signInButton')}
          </Button>
        </form>

        <div className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t('defaultAccountTip')}</span>
        </div>

        <div className="mt-5 text-center text-xs text-muted-foreground">{copyright}</div>
      </div>
    </div>
  )
}
