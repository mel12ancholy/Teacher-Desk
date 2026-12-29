import { useEffect, useMemo, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  ChevronDown,
  Clock,
  Coins,
  Contact,
  FileText,
  Grid,
  LayoutGrid,
  Library,
  Lock,
  LogOut,
  Medal,
  PanelLeftClose,
  PanelLeftOpen,
  School,
  Settings,
  TrendingUp,
  User,
  UserRound,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  Avatar,
  Badge,
  Button,
  Dropdown,
  Select,
  toast,
  type BadgeVariant,
} from '@teacher-desk/ui'
import { changeAppLocale, type AppLocale } from '@teacher-desk/i18n'
import { ALL_ROUTES, PAGE_REGISTRY, ROLE_LABEL_KEYS, type PageMeta } from './navigation'
import { useAuthStore } from './authStore'

const MENU_ICONS: Record<string, LucideIcon> = {
  '/dashboard': BarChart3,
  '/classes': School,
  '/students': User,
  '/seating': LayoutGrid,
  '/conduct-scores': Award,
  '/conduct-details': Medal,
  '/scores': FileText,
  '/attendance': Calendar,
  '/analysis': TrendingUp,
  '/users': Users,
  '/teachers': Contact,
  '/subjects': BookOpen,
  '/semesters': Library,
  '/logs': Clock,
  '/points': Coins,
  '/points-display': BarChart3,
  '/homework': FileText,
  '/notifications': Bell,
  '/settings': Settings,
  '/page-access': Lock,
  '/profile': UserRound,
  '/login': School,
}

const ROLE_BADGE_VARIANTS: Record<string, BadgeVariant> = {
  admin: 'destructive',
  class_teacher: 'warning',
  teacher: 'success',
}

/**
 * Legacy Layout.vue menu item visibility predicate:
 * - /dashboard is always shown
 * - adminOnly items (the 5 legacy admin menu pages) require isAdmin AND !hiddenPages.includes(path)
 * - all other inMenu items require !hiddenPages.includes(path)
 * (`inMenu: false` entries never appear in the menu.)
 */
export function isMenuItemVisible(
  item: Pick<PageMeta, 'path' | 'inMenu' | 'adminOnly'>,
  isAdmin: boolean,
  hiddenPages: readonly string[],
): boolean {
  if (!item.inMenu) return false
  if (item.path === '/dashboard') return true
  if (item.adminOnly) return isAdmin && !hiddenPages.includes(item.path)
  return !hiddenPages.includes(item.path)
}

export function Layout() {
  const { t, i18n } = useTranslation('layout')
  const { t: tc } = useTranslation('common')
  const location = useLocation()
  const navigate = useNavigate()

  const userInfo = useAuthStore((s) => s.userInfo)
  const systemSettings = useAuthStore((s) => s.systemSettings)
  const isAdmin = useAuthStore((s) => s.isAdmin)
  const hiddenPages = useAuthStore((s) => s.hiddenPages)
  const logout = useAuthStore((s) => s.logout)
  const fetchSystemSettings = useAuthStore((s) => s.fetchSystemSettings)
  const fetchPageAccess = useAuthStore((s) => s.fetchPageAccess)

  const [isCollapsed, setIsCollapsed] = useState(false)

  useEffect(() => {
    void fetchSystemSettings()
    void fetchPageAccess()
  }, [fetchSystemSettings, fetchPageAccess])

  const menuItems = useMemo(() => {
    const items = PAGE_REGISTRY.filter((item) =>
      isMenuItemVisible(item, isAdmin, hiddenPages),
    ).map((item) => ({ path: item.path, label: t(item.titleKey) }))

    // Legacy Layout.vue renders /page-access separately for admins only, not gated by hidden_pages.
    if (isAdmin) {
      items.push({ path: '/page-access', label: t('menuPageAccess') })
    }
    return items
  }, [isAdmin, hiddenPages, t])

  const currentTitle = useMemo(() => {
    const match = ALL_ROUTES.find((route) => route.path === location.pathname)
    return match ? t(match.titleKey) : t('currentPageFallback')
  }, [location.pathname, t])

  const role = userInfo?.role ?? ''
  const roleLabel = t(ROLE_LABEL_KEYS[role] ?? 'layout:roleUnknown')
  const realName = userInfo?.real_name || userInfo?.username || ''
  const avatarFallback = realName.trim().charAt(0) || 'U'
  const systemName =
    typeof systemSettings?.system_name === 'string' && systemSettings.system_name.trim()
      ? systemSettings.system_name
      : t('defaultSystemName')
  const systemLogo =
    typeof systemSettings?.system_logo === 'string' ? systemSettings.system_logo : ''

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

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const dropdownItems = [
    {
      label: t('profile'),
      icon: <UserRound className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => navigate('/profile'),
    },
    {
      label: t('settings'),
      icon: <Settings className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => toast.info(t('settingsInDevelopment')),
    },
    {
      label: tc('logout'),
      icon: <LogOut className="h-4 w-4" aria-hidden="true" />,
      onSelect: handleLogout,
      danger: true,
    },
  ]

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside
        data-collapsed={isCollapsed}
        className={`flex shrink-0 flex-col bg-sidebar text-white shadow-sm transition-all duration-300 motion-reduce:transition-none ${
          isCollapsed ? 'w-16' : 'w-[232px]'
        }`}
      >
        <div
          className={`flex min-h-16 items-center border-b border-white/10 bg-black/15 ${
            isCollapsed ? 'flex-col justify-center gap-2 py-2' : 'justify-between px-3 py-2'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            {systemLogo && !isCollapsed ? (
              <img
                src={systemLogo}
                alt={systemName}
                className="h-8 w-8 shrink-0 rounded object-contain"
              />
            ) : (
              <School className="h-6 w-6 shrink-0 text-emerald-300" aria-hidden="true" />
            )}
            {!isCollapsed ? (
              <h2 className="truncate text-base font-semibold tracking-wide text-white">{systemName}</h2>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-label={isCollapsed ? t('expandSidebar') : t('collapseSidebar')}
            aria-expanded={!isCollapsed}
            className="h-8 w-8 shrink-0 text-white/85 hover:bg-white/10 hover:text-white"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>

        <nav aria-label={systemName} className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
          {menuItems.map((item) => {
            const Icon = MENU_ICONS[item.path] ?? Grid
            const active =
              location.pathname === item.path ||
              (item.path !== '/dashboard' && location.pathname.startsWith(`${item.path}/`))
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                title={isCollapsed ? item.label : undefined}
                className={`relative flex h-11 items-center rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
                  isCollapsed ? 'justify-center px-0' : 'gap-3 px-3'
                } ${
                  active
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-white/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r bg-white"
                  />
                ) : null}
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                {!isCollapsed ? <span className="truncate">{item.label}</span> : null}
              </Link>
            )
          })}
        </nav>

        {!isCollapsed ? (
          <div className="flex h-10 items-center justify-center border-t border-white/10 bg-black/15 text-xs text-white/60 tabular-nums">
            v2.0.0
          </div>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-6 shadow-xs">
          <div className="flex min-w-0 items-center gap-4">
            <nav aria-label={t('breadcrumbLabel')} className="flex items-center gap-2 text-sm">
              <Link
                to="/dashboard"
                className="text-muted-foreground transition-colors hover:text-primary motion-reduce:transition-none"
              >
                {t('home')}
              </Link>
              <span className="text-muted-foreground" aria-hidden="true">
                /
              </span>
              <span className="truncate font-medium text-foreground" aria-current="page">
                {currentTitle}
              </span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden items-center gap-2 border-r border-border pr-3 md:flex">
              <a
                href="https://github.com/joyapple/DD-CLASS"
                target="_blank"
                rel="noreferrer"
                title="GitHub"
                aria-label="GitHub"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                  <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
                </svg>
              </a>
              <a
                href="https://gitee.com/joyapple2020/dd-class"
                target="_blank"
                rel="noreferrer"
                title="Gitee"
                aria-label="Gitee"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
              >
                G
              </a>
            </div>

            <Select
              aria-label={t('switchLanguage')}
              value={selectLocale}
              onChange={(event) => {
                void changeAppLocale(event.target.value as AppLocale)
              }}
              className="h-8 w-auto min-w-[7rem] bg-card py-1 text-xs"
            >
              {localeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Dropdown
              align="end"
              items={dropdownItems}
              trigger={
                <button
                  type="button"
                  aria-label={t('userMenu')}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Avatar
                    fallback={avatarFallback}
                    alt={realName}
                    className="h-8 w-8 bg-primary text-xs font-semibold text-primary-foreground"
                  />
                  <span className="hidden font-medium text-foreground sm:inline">{realName}</span>
                  <Badge variant={ROLE_BADGE_VARIANTS[role] ?? 'secondary'}>{roleLabel}</Badge>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                </button>
              }
            />
          </div>
        </header>

        <main className="min-w-0 flex-1 bg-background p-5">
          <Outlet />
        </main>

        <footer className="flex h-11 shrink-0 items-center justify-center border-t border-border bg-card text-xs text-muted-foreground">
          {t('footerCopyright')}
        </footer>
      </div>
    </div>
  )
}

export default Layout
