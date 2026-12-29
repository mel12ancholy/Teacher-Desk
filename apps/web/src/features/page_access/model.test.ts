import { describe, expect, it } from 'vitest'
import {
  APP_ROLES,
  buildBatchConfigs,
  buildPageAccessRows,
  isProtectedCheckbox,
  toggleRowVisibility,
} from './model'

describe('page_access/model', () => {
  it('builds rows covering PAGE_REGISTRY plus /profile and /page-access', () => {
    const rows = buildPageAccessRows()
    const paths = rows.map((r) => r.path)
    expect(paths).toContain('/dashboard')
    expect(paths).toContain('/profile')
    expect(paths).toContain('/page-access')
    expect(rows).toHaveLength(21)
    expect(new Set(paths).size).toBe(21)
  })

  it('merges backend configs by role + page_path and defaults missing to visible', () => {
    const rows = buildPageAccessRows([
      { id: 1, role: 'teacher', page_path: '/scores', is_visible: false, updated_at: '2026-01-01T00:00:00' },
    ])
    const scores = rows.find((r) => r.path === '/scores')!
    expect(scores.teacher).toBe(false)
    expect(scores.class_teacher).toBe(true)
    expect(scores.admin).toBe(true)
  })

  it('protects dashboard and profile for all roles and page-access for admin', () => {
    for (const role of APP_ROLES) {
      expect(isProtectedCheckbox('/dashboard', role)).toBe(true)
      expect(isProtectedCheckbox('/profile', role)).toBe(true)
    }
    expect(isProtectedCheckbox('/page-access', 'admin')).toBe(true)
    expect(isProtectedCheckbox('/scores', 'admin')).toBe(false)
    expect(isProtectedCheckbox('/scores', 'teacher')).toBe(false)
  })

  it('forces protected rows to visible true even if stale config says false and ignores unchecking them', () => {
    const configs = [
      { id: 1, role: 'admin', page_path: '/dashboard', is_visible: false, updated_at: '2026-01-01T00:00:00' },
      { id: 2, role: 'teacher', page_path: '/profile', is_visible: false, updated_at: '2026-01-01T00:00:00' },
      { id: 3, role: 'admin', page_path: '/page-access', is_visible: false, updated_at: '2026-01-01T00:00:00' },
    ]
    const rows = buildPageAccessRows(configs)
    for (const role of APP_ROLES) {
      expect(rows.find((r) => r.path === '/dashboard')![role]).toBe(true)
      expect(rows.find((r) => r.path === '/profile')![role]).toBe(true)
    }
    expect(rows.find((r) => r.path === '/page-access')!.admin).toBe(true)

    const toggled = toggleRowVisibility(rows, '/dashboard', 'teacher', false)
    expect(toggled.find((r) => r.path === '/dashboard')!.teacher).toBe(true)
    // Immutability: original untouched
    expect(rows.find((r) => r.path === '/scores')!.teacher).toBe(true)
  })

  it('toggleRowVisibility updates ordinary non-admin pages and builds payload skipping adminOnly non-admin cells', () => {
    const rows = toggleRowVisibility(buildPageAccessRows(), '/scores', 'class_teacher', false)
    expect(rows.find((r) => r.path === '/scores')!.class_teacher).toBe(false)

    const configs = buildBatchConfigs(rows)
    const scoresTeacher = configs.find((c) => c.page_path === '/scores' && c.role === 'class_teacher')
    expect(scoresTeacher).toEqual({ role: 'class_teacher', page_path: '/scores', is_visible: false })
    // adminOnly page /classes only sends admin config, never class_teacher/teacher
    expect(configs.some((c) => c.page_path === '/classes' && c.role !== 'admin')).toBe(false)
    expect(configs.some((c) => c.page_path === '/classes' && c.role === 'admin')).toBe(true)
    // Protected rows always sent as visible true
    expect(configs.find((c) => c.page_path === '/dashboard' && c.role === 'admin')!.is_visible).toBe(true)
    expect(configs.find((c) => c.page_path === '/profile' && c.role === 'teacher')!.is_visible).toBe(true)
  })
})
