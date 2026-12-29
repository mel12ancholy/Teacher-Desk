import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Bell, BookOpen, ClipboardList, GraduationCap, Home, LogOut } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button, Select } from '@teacher-desk/ui'
import { changeAppLocale, type AppLocale } from '@teacher-desk/i18n'
import { clearParentSession, PARENT_AUTH_STORAGE_KEYS } from './guards'

export { clearParentSession, PARENT_AUTH_STORAGE_KEYS }

interface ParentNavItem {
  path: string
  labelKey: string
  icon: LucideIcon
}

const PARENT_NAV_ITEMS: readonly ParentNavItem[] = [
  { path: '/home', labelKey: 'navHome', icon: Home },
  { path: '/scores', labelKey: 'navScores', icon: BookOpen },
  { path: '/homework', labelKey: 'navHomework', icon: ClipboardList },
  { path: '/notifications', labelKey: 'navNotifications', icon: Bell },
]

function readLocalValue(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

/** Mobile-first shell for the parent portal (all visible strings via `parent_shell` i18n). */
export function ParentLayout() {
  const { t, i18n } = useTranslation('parent_shell')
  const location = useLocation()
  const navigate = useNavigate()

  const studentName = readLocalValue('student_name') || t('studentFallback')
  const className = readLocalValue('class_name')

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

  const handleExit = () => {
    clearParentSession()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card shadow-xs">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link
            to="/home"
            className="flex items-center gap-2 text-base font-semibold text-primary"
          >
            <GraduationCap className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>{t('appTitle')}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={t('switchLanguage')}
              value={selectLocale}
              onChange={(event) => {
                void changeAppLocale(event.target.value as AppLocale)
              }}
              className="h-8 w-auto min-w-[6.5rem] bg-card px-2 py-1 text-xs"
            >
              {localeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleExit}
              className="text-muted-foreground hover:text-foreground"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {t('exitBinding')}
            </Button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl px-4 pb-3">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-background px-4 py-3">
            <div
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground"
            >
              {studentName.trim().charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-foreground">{studentName}</p>
              {className ? (
                <p className="truncate text-xs text-muted-foreground">{className}</p>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 pb-24 sm:pb-6">
        <Outlet />
      </main>

      <nav
        aria-label={t('appTitle')}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 backdrop-blur sm:static sm:bg-card sm:backdrop-blur-none"
      >
        <div className="mx-auto grid w-full max-w-3xl grid-cols-4 gap-1 px-2 py-1.5 sm:px-4 sm:py-2">
          {PARENT_NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const label = t(item.labelKey)
            const active =
              location.pathname === item.path ||
              location.pathname.startsWith(`${item.path}/`)
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors motion-reduce:transition-none sm:flex-row sm:gap-2 sm:text-sm ${
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </div>
  )
}

export default ParentLayout
