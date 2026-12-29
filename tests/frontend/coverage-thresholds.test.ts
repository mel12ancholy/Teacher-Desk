import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  aggregateCoverage,
  checkCoverageThresholds,
  DEFAULT_COVERAGE_THRESHOLDS,
  runCli,
} from '../../scripts/check_coverage_thresholds.mjs'

const ROOT = path.resolve(__dirname, '../..')

function entry(linesCovered: number, linesTotal: number, branchesCovered = 8, branchesTotal = 10) {
  return {
    lines: { covered: linesCovered, total: linesTotal },
    statements: { covered: linesCovered, total: linesTotal },
    functions: { covered: 9, total: 10 },
    branches: { covered: branchesCovered, total: branchesTotal },
  }
}

describe('check_coverage_thresholds aggregate per directory', () => {
  it('aggregates covered/total across all files in a group regardless of path separator or case', () => {
    const summary = {
      total: entry(1, 100),
      [path.join(ROOT, 'apps', 'web', 'src', 'a.ts')]: entry(80, 100, 8, 10),
      [`apps/web/src/sub/b.ts`]: entry(20, 100, 4, 10),
      [path.join(ROOT, 'apps', 'web', 'src', 'a.test.ts')]: entry(100, 100),
      [path.join(ROOT, 'packages', 'i18n', 'src', 'locales', 'gen.ts')]: entry(100, 100),
      [path.join(ROOT, 'apps', 'parent', 'src', 'p.ts')]: entry(95, 100, 9, 10),
    }
    const web = aggregateCoverage(summary, 'apps/web', ROOT)
    expect(web.lines.total).toBe(200)
    expect(web.lines.covered).toBe(100)
    expect(web.lines.pct).toBeCloseTo(50)
    expect(web.branches.pct).toBeCloseTo(60)

    const pkg = aggregateCoverage(summary, 'packages/i18n', ROOT)
    expect(pkg.lines.total).toBe(0)
  })

  it('passes when every metric meets threshold and fails when any metric is below or group empty', () => {
    const summary = {
      [path.join(ROOT, 'packages', 'shared', 'src', 'http.ts')]: {
        lines: { covered: 90, total: 100 },
        statements: { covered: 90, total: 100 },
        functions: { covered: 85, total: 100 },
        branches: { covered: 76, total: 100 },
      },
    }
    const thresholds = {
      'packages/shared': { lines: 80, statements: 80, functions: 80, branches: 75 },
      'apps/web': { lines: 50, statements: 50, functions: 50, branches: 50 },
    }
    const report = checkCoverageThresholds(summary, thresholds, ROOT)
    expect(report.ok).toBe(false)
    const shared = report.groups.find((g) => g.group === 'packages/shared')!
    expect(shared.pass).toBe(true)
    const web = report.groups.find((g) => g.group === 'apps/web')!
    expect(web.pass).toBe(false)
    expect(web.failures.length).toBe(4)

    summary[`${path.join(ROOT, 'apps', 'web', 'src', 'page.tsx')}`] = {
      lines: { covered: 50, total: 100 },
      statements: { covered: 50, total: 100 },
      functions: { covered: 50, total: 100 },
      branches: { covered: 50, total: 100 },
    }
    expect(checkCoverageThresholds(summary, thresholds, ROOT).ok).toBe(true)
  })

  it('CLI runCli returns 0 on passing summary file, 1 on failing metrics and 1 on missing file', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-cov-thresholds-'))
    try {
      const missingCode = runCli(['--summary', path.join(tmp, 'nope.json')], tmp)
      expect(missingCode).toBe(1)

      const passSummary = {
        [path.join(tmp, 'packages', 'shared', 'src', 'a.ts')]: {
          lines: { covered: 100, total: 100 },
          statements: { covered: 100, total: 100 },
          functions: { covered: 100, total: 100 },
          branches: { covered: 100, total: 100 },
        },
        [path.join(tmp, 'packages', 'i18n', 'src', 'b.ts')]: {
          lines: { covered: 90, total: 100 },
          statements: { covered: 90, total: 100 },
          functions: { covered: 85, total: 100 },
          branches: { covered: 80, total: 100 },
        },
      }
      // Use custom cwd with only partial groups: DEFAULT thresholds also include apps groups,
      // so assert non-zero exit for partial coverage and zero exit with all 4 groups.
      const partialFile = path.join(tmp, 'partial.json')
      fs.writeFileSync(partialFile, JSON.stringify(passSummary))
      expect(runCli(['--summary', partialFile], tmp)).toBe(1)

      const full: Record<string, ReturnType<typeof entry>> = { ...passSummary }
      const groups: Array<[string, string]> = [
        ['apps/web', 'src/a.tsx'],
        ['apps/parent', 'src/b.tsx'],
      ]
      for (const [group, relFile] of groups) {
        const t = DEFAULT_COVERAGE_THRESHOLDS[group]
        full[path.join(tmp, group, relFile)] = {
          lines: { covered: t.lines, total: 100 },
          statements: { covered: t.statements, total: 100 },
          functions: { covered: t.functions, total: 100 },
          branches: { covered: t.branches, total: 100 },
        }
      }
      const fullFile = path.join(tmp, 'full.json')
      fs.writeFileSync(fullFile, JSON.stringify(full))
      expect(runCli(['--summary', fullFile], tmp)).toBe(0)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
