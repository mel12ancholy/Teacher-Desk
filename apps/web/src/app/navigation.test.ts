import { describe, expect, it } from 'vitest'
import { ensureI18nInitialized } from '@teacher-desk/i18n'
import zhLayout from '../../../../packages/i18n/src/locales/zh-CN/layout.json'
import enLayout from '../../../../packages/i18n/src/locales/en-US/layout.json'
import {
  ADMIN_REQUIRED_PATHS,
  ALL_ROUTES,
  NON_HIDEABLE_PATHS,
  PAGE_REGISTRY,
  PROTECTED_ROUTE_PATHS,
  ROLE_LABELS,
  ROLE_LABEL_KEYS,
} from './navigation'
import { routeLoaders, ROUTE_MODULE_PATHS } from './router'
import { parentRouteLoaders, PARENT_ROUTE_MODULE_PATHS } from '@parent/app/router'
import { parentAccessDecision } from '@parent/app/guards'

const EXPECTED_PROTECTED_21 = [
  '/dashboard',
  '/classes',
  '/students',
  '/seating',
  '/conduct-scores',
  '/conduct-details',
  '/scores',
  '/attendance',
  '/analysis',
  '/users',
  '/teachers',
  '/subjects',
  '/semesters',
  '/logs',
  '/points',
  '/points-display',
  '/settings',
  '/homework',
  '/notifications',
  '/page-access',
  '/profile',
]

const EXPECTED_MODULE_PATHS: Record<string, string> = {
  '/login': '../features/auth/LoginPage.tsx',
  '/dashboard': '../features/dashboard/DashboardPage.tsx',
  '/classes': '../features/classes/ClassesPage.tsx',
  '/students': '../features/students/StudentsPage.tsx',
  '/seating': '../features/seating/SeatingPage.tsx',
  '/conduct-scores': '../features/conduct/ConductScoresPage.tsx',
  '/conduct-details': '../features/conduct/ConductDetailsPage.tsx',
  '/scores': '../features/scores/ScoresPage.tsx',
  '/attendance': '../features/attendance/AttendancePage.tsx',
  '/analysis': '../features/analytics/ScoreAnalysisPage.tsx',
  '/users': '../features/users/UsersPage.tsx',
  '/teachers': '../features/teachers/TeachersPage.tsx',
  '/subjects': '../features/subjects/SubjectsPage.tsx',
  '/semesters': '../features/semesters/SemestersPage.tsx',
  '/logs': '../features/logs/LogsPage.tsx',
  '/points': '../features/points/PointsPage.tsx',
  '/points-display': '../features/points/PointsDisplayPage.tsx',
  '/settings': '../features/settings/SettingsPage.tsx',
  '/homework': '../features/homework/HomeworkPage.tsx',
  '/notifications': '../features/notifications/NotificationsPage.tsx',
  '/page-access': '../features/page_access/PageAccessPage.tsx',
  '/profile': '../features/auth/ProfilePage.tsx',
}

describe('navigation registry and route tables', () => {
  it('ALL_ROUTES has exactly 22 unique URL paths (1 login + 21 protected)', () => {
    expect(ALL_ROUTES).toHaveLength(22)
    const paths = ALL_ROUTES.map((r) => r.path)
    expect(new Set(paths).size).toBe(22)
    expect(paths).toContain('/login')
    for (const p of EXPECTED_PROTECTED_21) {
      expect(paths).toContain(p)
    }
  })

  it('PROTECTED_ROUTE_PATHS equals the exact 21 protected paths', () => {
    expect(PROTECTED_ROUTE_PATHS).toHaveLength(21)
    expect([...PROTECTED_ROUTE_PATHS]).toEqual(EXPECTED_PROTECTED_21)
    expect(PROTECTED_ROUTE_PATHS).not.toContain('/login')
  })

  it('PAGE_REGISTRY matches legacy pages.js 19 entries, 17 inMenu, 5 adminOnly', () => {
    expect(PAGE_REGISTRY).toHaveLength(19)
    expect(PAGE_REGISTRY.filter((p) => p.inMenu)).toHaveLength(17)
    expect(PAGE_REGISTRY.filter((p) => p.adminOnly)).toHaveLength(5)
    expect(PAGE_REGISTRY.filter((p) => !p.inMenu).map((p) => p.path).sort()).toEqual([
      '/conduct-details',
      '/points-display',
    ])
    expect(PAGE_REGISTRY.map((p) => p.path)).not.toContain('/page-access')

    const teachers = PAGE_REGISTRY.find((p) => p.path === '/teachers')
    expect(teachers?.adminOnly).toBe(false)

    expect(PAGE_REGISTRY.map((p) => p.path)).toEqual([
      '/dashboard',
      '/classes',
      '/students',
      '/seating',
      '/conduct-scores',
      '/conduct-details',
      '/scores',
      '/attendance',
      '/analysis',
      '/users',
      '/teachers',
      '/subjects',
      '/semesters',
      '/logs',
      '/points',
      '/points-display',
      '/homework',
      '/notifications',
      '/settings',
    ])
    for (const item of PAGE_REGISTRY) {
      expect(typeof item.title).toBe('string')
      expect(item.title.length).toBeGreaterThan(0)
    }
  })

  it('exports ADMIN_REQUIRED_PATHS (6), NON_HIDEABLE_PATHS and role maps', () => {
    expect([...ADMIN_REQUIRED_PATHS]).toEqual([
      '/classes',
      '/users',
      '/semesters',
      '/logs',
      '/settings',
      '/page-access',
    ])
    expect(NON_HIDEABLE_PATHS).toContain('/dashboard')
    expect(NON_HIDEABLE_PATHS).toContain('/profile')

    expect(Object.keys(ROLE_LABEL_KEYS).sort()).toEqual(['admin', 'class_teacher', 'teacher'])
    expect(Object.keys(ROLE_LABELS).sort()).toEqual(['admin', 'class_teacher', 'teacher'])
  })

  it('every titleKey and ROLE_LABEL_KEYS resolves to non-empty i18n strings in zh-CN and en-US', async () => {
    const keysToCheck = [
      ...PAGE_REGISTRY.map((item) => item.titleKey),
      ...ALL_ROUTES.map((r) => r.titleKey),
      ...Object.values(ROLE_LABEL_KEYS),
    ]
    const i18n = ensureI18nInitialized('zh-CN')
    for (const fullKey of keysToCheck) {
      expect(fullKey).toContain(':')
      const [ns, key] = fullKey.split(':')
      expect(typeof (zhLayout as Record<string, string>)[key], `zh-CN ${fullKey}`).toBe('string')
      expect((zhLayout as Record<string, string>)[key].length).toBeGreaterThan(0)
      expect(typeof (enLayout as Record<string, string>)[key], `en-US ${fullKey}`).toBe('string')
      expect((enLayout as Record<string, string>)[key].length).toBeGreaterThan(0)
      expect((enLayout as Record<string, string>)[key]).not.toMatch(/[\u4e00-\u9fff]/)

      await i18n.changeLanguage('zh-CN')
      expect(i18n.t(`${ns}:${key}`)).not.toBe(`${ns}:${key}`)
      expect(i18n.t(`${ns}:${key}`).length).toBeGreaterThan(0)
      await i18n.changeLanguage('en-US')
      expect(i18n.t(`${ns}:${key}`)).not.toBe(`${ns}:${key}`)
      expect(i18n.t(`${ns}:${key}`)).not.toMatch(/[\u4e00-\u9fff]/)
    }
    await i18n.changeLanguage('zh-CN')
  })

  it('routeLoaders covers all 22 routes and maps to exact feature page glob module paths', () => {
    expect(Object.keys(routeLoaders).sort()).toEqual([...ALL_ROUTES.map((r) => r.path)].sort())
    for (const path of ALL_ROUTES.map((r) => r.path)) {
      expect(typeof routeLoaders[path]).toBe('function')
    }
    expect(ROUTE_MODULE_PATHS).toEqual(EXPECTED_MODULE_PATHS)
  })

  it('parent route loaders and module paths cover the 5 parent URLs', () => {
    const expectedUrls = ['/login', '/home', '/scores', '/homework', '/notifications']
    expect(Object.keys(parentRouteLoaders).sort()).toEqual([...expectedUrls].sort())
    for (const url of expectedUrls) {
      expect(typeof parentRouteLoaders[url]).toBe('function')
    }
    expect(PARENT_ROUTE_MODULE_PATHS).toEqual({
      '/login': '../features/auth/LoginPage.tsx',
      '/home': '../features/overview/HomePage.tsx',
      '/scores': '../features/scores/ScoresPage.tsx',
      '/homework': '../features/homework/HomeworkPage.tsx',
      '/notifications': '../features/notifications/NotificationsPage.tsx',
    })
  })

  it('parentAccessDecision matches legacy parent router beforeEach', () => {
    for (const p of ['/home', '/scores', '/homework', '/notifications']) {
      expect(parentAccessDecision(p, false)).toBe('/login')
      expect(parentAccessDecision(p, true)).toBeNull()
    }
    expect(parentAccessDecision('/scores?exam=midterm', false)).toBe('/login')
    expect(parentAccessDecision('/login', false)).toBeNull()
    expect(parentAccessDecision('/login', true)).toBeNull()
    expect(parentAccessDecision('/', false)).toBeNull()
    expect(parentAccessDecision('/', true)).toBeNull()
  })
})
