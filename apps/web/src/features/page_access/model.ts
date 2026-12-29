import {
  ADMIN_ALWAYS_ACCESSIBLE_PATHS,
  ADMIN_REQUIRED_PATHS,
  NON_HIDEABLE_PATHS,
  PAGE_REGISTRY,
} from '@web/app/navigation'
import type { AppRole, PageAccessConfigItem, PageAccessItem, PageAccessRow } from './types'

export const APP_ROLES: readonly AppRole[] = ['admin', 'class_teacher', 'teacher']

interface BasePageMeta {
  path: string
  titleKey: string
  inMenu: boolean
  adminOnly: boolean
}

const EXTRA_PROTECTED_PAGE_META: readonly BasePageMeta[] = [
  {
    path: '/page-access',
    titleKey: 'layout:menuPageAccess',
    inMenu: false,
    adminOnly: ADMIN_REQUIRED_PATHS.includes('/page-access'),
  },
  {
    path: '/profile',
    titleKey: 'layout:profile',
    inMenu: false,
    adminOnly: ADMIN_REQUIRED_PATHS.includes('/profile'),
  },
]

const ALL_PAGE_META: readonly BasePageMeta[] = [
  ...PAGE_REGISTRY.map((p) => ({
    path: p.path,
    titleKey: p.titleKey,
    inMenu: p.inMenu,
    adminOnly: p.adminOnly,
  })),
  ...EXTRA_PROTECTED_PAGE_META,
]

/**
 * Non-hideable protection rules:
 * - `/dashboard` and `/profile` cannot be hidden for any role.
 * - `/page-access` cannot be hidden for `admin` (prevents locking admin out of page-access management).
 */
export function isProtectedCheckbox(path: string, role: string): boolean {
  if (NON_HIDEABLE_PATHS.includes(path)) return true
  if (role === 'admin' && ADMIN_ALWAYS_ACCESSIBLE_PATHS.includes(path)) return true
  return false
}

export function buildPageAccessRows(configs: readonly PageAccessConfigItem[] = []): PageAccessRow[] {
  const byKey = new Map<string, boolean>()
  for (const c of configs) {
    if (c && typeof c.role === 'string' && typeof c.page_path === 'string') {
      byKey.set(`${c.role}|${c.page_path}`, Boolean(c.is_visible))
    }
  }

  return ALL_PAGE_META.map((meta) => {
    const row: PageAccessRow = {
      path: meta.path,
      titleKey: meta.titleKey,
      inMenu: meta.inMenu,
      adminOnly: meta.adminOnly,
      admin: true,
      class_teacher: true,
      teacher: true,
    }
    for (const role of APP_ROLES) {
      const key = `${role}|${meta.path}`
      let visible = byKey.has(key) ? Boolean(byKey.get(key)) : true
      if (isProtectedCheckbox(meta.path, role)) visible = true
      row[role] = visible
    }
    return row
  })
}

export function toggleRowVisibility(
  rows: readonly PageAccessRow[],
  path: string,
  role: AppRole,
  visible: boolean,
): PageAccessRow[] {
  return rows.map((row) => {
    if (row.path !== path) return row
    if (isProtectedCheckbox(path, role)) return { ...row, [role]: true }
    if (row.adminOnly && role !== 'admin') return row
    return { ...row, [role]: visible }
  })
}

/**
 * Builds `PageAccessBatchUpdate.configs`: skips adminOnly pages for non-admin roles
 * (matching legacy PageAccess.vue handleSave) and always emits is_visible=true for protected cells.
 */
export function buildBatchConfigs(rows: readonly PageAccessRow[]): PageAccessItem[] {
  const configs: PageAccessItem[] = []
  for (const row of rows) {
    for (const role of APP_ROLES) {
      if (row.adminOnly && role !== 'admin') continue
      const isVisible = isProtectedCheckbox(row.path, role) ? true : Boolean(row[role])
      configs.push({ role, page_path: row.path, is_visible: isVisible })
    }
  }
  return configs
}
