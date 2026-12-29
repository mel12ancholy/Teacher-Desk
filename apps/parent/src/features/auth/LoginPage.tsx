import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { GraduationCap, HelpCircle, Info, KeyRound } from 'lucide-react'
import { Alert, Button, Card, FormField, Input, Select, toast } from '@teacher-desk/ui'
import { changeAppLocale, type AppLocale } from '@teacher-desk/i18n'
import { getStudent, verifyCode } from './api'
import {
  mapVerifyInvalidReason,
  validateParentCode,
} from '../../shared/domain'

function readErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const status = (error as { status?: unknown }).status
  return typeof status === 'number' ? status : undefined
}

export default function LoginPage() {
  const { t, i18n } = useTranslation('parent')
  const navigate = useNavigate()

  const [codeInput, setCodeInput] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const pseudoEnabled =
    Boolean(import.meta.env.DEV) || import.meta.env.VITE_ENABLE_PSEUDO_LOCALE === 'true'
  const activeLocale = i18n.language || 'zh-CN'
  const selectLocale = activeLocale === 'en-XA' && !pseudoEnabled ? 'en-US' : activeLocale
  const localeOptions = [
    { value: 'zh-CN', label: String(i18n.getResource('zh-CN', 'layout', 'zhCN') || 'zh-CN') },
    { value: 'en-US', label: String(i18n.getResource('en-US', 'layout', 'enUS') || 'English') },
    ...(pseudoEnabled
      ? [
          {
            value: 'en-XA',
            label: String(i18n.getResource('en-US', 'layout', 'pseudoLocaleLabel') || 'en-XA'),
          },
        ]
      : []),
  ]

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading) return

    const validation = validateParentCode(codeInput)
    if (!validation.valid) {
      setSubmitError(null)
      if (validation.reason === 'required') {
        setFieldError(t('codeRequired'))
      } else if (validation.reason === 'length') {
        setFieldError(t('codeLengthInvalid'))
      } else {
        setFieldError(t('codeFormatInvalid'))
      }
      return
    }

    setFieldError(null)
    setSubmitError(null)
    setLoading(true)

    try {
      const verifyResult = await verifyCode(validation.code)
      if (!verifyResult.valid) {
        const reason = mapVerifyInvalidReason(verifyResult.message)
        setSubmitError(reason === 'expired' ? t('codeExpired') : t('codeInvalid'))
        return
      }

      const student = await getStudent(validation.code)

      // Write all 5 session keys together only after both verify and getStudent succeed,
      // so a failed getStudent never leaves a guard-passing half session or clobbers an old one.
      localStorage.setItem('parent_code', validation.code)
      localStorage.setItem('student_name', verifyResult.student_name ?? '')
      localStorage.setItem('class_name', verifyResult.class_name ?? '')
      localStorage.setItem('student_id', String(student.student_id ?? ''))
      localStorage.setItem('class_id', String(student.class_id ?? ''))

      toast.success(t('bindSuccess', { name: verifyResult.student_name ?? validation.code }))
      navigate('/home', { replace: true })
    } catch (error: unknown) {
      const status = readErrorStatus(error)
      if (status === 429) {
        setSubmitError(t('rateLimitError'))
      } else if (status !== undefined) {
        setSubmitError(t('verifyRequestFailed'))
      } else {
        setSubmitError(t('common:networkError'))
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="absolute right-4 top-4 flex items-center gap-2">
        <Select
          aria-label={t('parent_shell:switchLanguage')}
          value={selectLocale}
          onChange={(event) => {
            void changeAppLocale(event.target.value as AppLocale)
          }}
          className="h-10 w-auto min-w-[7rem] bg-card text-sm"
        >
          {localeOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      </div>

      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
            <GraduationCap className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-foreground">
            {t('parent_shell:appTitle')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('loginSubtitle')}</p>
        </div>

        <Card>
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <FormField
              label={
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  {t('parentCodeLabel')}
                </span>
              }
              htmlFor="parent-code-input"
              error={fieldError ?? undefined}
            >
              <Input
                id="parent-code-input"
                value={codeInput}
                maxLength={8}
                placeholder={t('parentCodePlaceholder')}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                disabled={loading}
                onChange={(event) => {
                  setCodeInput(event.target.value)
                  if (fieldError) setFieldError(null)
                }}
                className="h-11 text-base tracking-widest"
              />
            </FormField>

            {submitError ? (
              <Alert variant="error" title={t('loginErrorTitle')}>
                {submitError}
              </Alert>
            ) : null}

            <Button
              type="submit"
              size="lg"
              loading={loading}
              className="h-11 w-full text-base"
            >
              {loading ? t('verifying') : t('bindChild')}
            </Button>
          </form>
        </Card>

        <ul className="mt-6 space-y-2 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          <li className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t('tipCodeSource')}</span>
          </li>
          <li className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t('tipContactTeacher')}</span>
          </li>
        </ul>
      </div>
    </div>
  )
}
