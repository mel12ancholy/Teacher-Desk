import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { routeLoaders } from './router'
import { parentRouteLoaders } from '../../../parent/src/app/router'

// Resolve from Vitest cwd (repository root) rather than `new URL(..., import.meta.url)` which Vite rewrites.
const repoRoot = process.cwd()

const EXPECTED_TEACHER_PATHS = [
  '/login', '/profile', '/dashboard', '/classes', '/students', '/seating',
  '/conduct-scores', '/conduct-details', '/scores', '/attendance', '/analysis',
  '/users', '/teachers', '/subjects', '/semesters', '/logs', '/points',
  '/points-display', '/homework', '/notifications', '/settings', '/page-access',
].sort()

const EXPECTED_PARENT_PATHS = ['/login', '/home', '/scores', '/homework', '/notifications'].sort()

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, out)
    else out.push(full)
  }
  return out
}

describe('global route lazy module contract (22 teacher + 5 parent)', () => {
  it('registers exactly the 22 teacher URLs and 5 parent URLs', () => {
    expect(Object.keys(routeLoaders).sort()).toEqual(EXPECTED_TEACHER_PATHS)
    expect(Object.keys(parentRouteLoaders).sort()).toEqual(EXPECTED_PARENT_PATHS)
  })

  for (const [url, loader] of Object.entries(routeLoaders)) {
    it(`teacher route ${url} lazy module has a default export component`, async () => {
      const mod = await loader()
      const type = typeof mod.default
      expect(type === 'function' || (type === 'object' && mod.default !== null)).toBe(true)
    })
  }

  for (const [url, loader] of Object.entries(parentRouteLoaders)) {
    it(`parent route ${url} lazy module has a default export component`, async () => {
      const mod = await loader()
      const type = typeof mod.default
      expect(type === 'function' || (type === 'object' && mod.default !== null)).toBe(true)
    })
  }
})

describe('no legacy Vue / Element Plus source residue in apps and packages', () => {
  const roots = [path.join(repoRoot, 'apps'), path.join(repoRoot, 'packages')]
  const files = roots.flatMap((r) => walkFiles(r))

  it('contains no .vue source files', () => {
    const vueFiles = files.filter((f) => f.endsWith('.vue'))
    expect(vueFiles).toEqual([])
  })

  it('has no imports from vue / vue-router / pinia / element-plus and no .el- selectors', () => {
    const forbidden = [
      /from\s+['"](?:vue|vue-router|pinia|element-plus)(?:\/[^'"]*)?['"]/,
      /require\(\s*['"](?:vue|vue-router|pinia|element-plus)(?:\/[^'"]*)?['"]\s*\)/,
      /@vitejs\/plugin-vue/,
      /\.el-[a-z0-9-]+/i,
    ]
    const offenders: string[] = []
    for (const file of files) {
      if (!/\.(?:[cm]?[jt]sx?|css)$/.test(file)) continue
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx') || file.endsWith('.d.ts')) continue
      const text = fs.readFileSync(file, 'utf8')
      for (const pattern of forbidden) {
        if (pattern.test(text)) {
          offenders.push(`${path.relative(repoRoot, file)}: ${pattern}`)
          break
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
