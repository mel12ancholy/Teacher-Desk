import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const METRICS = ['lines', 'statements', 'functions', 'branches']

// NOTE: packages/* use strict spec minimums (lines/functions/statements >= 80, branches >= 75).
// apps/web and apps/parent floors are set from measured full-suite coverage rounded DOWN to the
// nearest multiple of 5 (only-up-never-down rule; see docs/architecture/testing.md).
export const DEFAULT_COVERAGE_THRESHOLDS = {
  'packages/shared': { lines: 80, statements: 80, functions: 80, branches: 75 },
  'packages/i18n': { lines: 80, statements: 80, functions: 80, branches: 75 },
  // Measured full-suite aggregates (lines/statements/functions/branches):
  // apps/web 96.06 / 96.06 / 90.35 / 81.39 -> floor to 5 -> 95 / 95 / 90 / 80.
  'apps/web': { lines: 95, statements: 95, functions: 90, branches: 80 },
  // apps/parent 98.07 / 98.07 / 90.67 / 73.40 -> floor to 5 -> 95 / 95 / 90 / 70.
  'apps/parent': { lines: 95, statements: 95, functions: 90, branches: 70 },
}

const METRIC_KEY = {
  lines: 'lines',
  statements: 'statements',
  functions: 'functions',
  branches: 'branches',
}

function toRelativePosix(filePath, rootDir) {
  const absRoot = path.resolve(rootDir)
  const absFile = path.isAbsolute(filePath)
    ? path.normalize(filePath)
    : path.resolve(absRoot, filePath)
  return path.relative(absRoot, absFile).split(path.sep).join('/')
}

export function aggregateCoverage(coverageSummary, dirPrefix, rootDir = process.cwd()) {
  const prefix = dirPrefix.replace(/\\/g, '/').replace(/\/+$/, '') + '/'
  const totals = {}
  for (const metric of METRICS) {
    totals[metric] = { covered: 0, total: 0 }
  }

  for (const [key, value] of Object.entries(coverageSummary || {})) {
    if (!key || key === 'total' || typeof value !== 'object' || value === null) continue
    const rel = toRelativePosix(key, rootDir)
    // Case-insensitive compare for Windows drive letters; app paths themselves are lowercase.
    const relCmp = process.platform === 'win32' ? rel.toLowerCase() : rel
    const prefixCmp = process.platform === 'win32' ? prefix.toLowerCase() : prefix
    if (!relCmp.startsWith(prefixCmp)) continue
    // Exclude locale JSON-like generated assets defensively (only ts/tsx files are summarized).
    if (!/\.(ts|tsx)$/.test(relCmp) || /\.(test|spec)\.(ts|tsx)$/.test(relCmp) || relCmp.includes('/locales/')) {
      continue
    }
    for (const metric of METRICS) {
      const entry = value[METRIC_KEY[metric]]
      if (entry && typeof entry.total === 'number' && typeof entry.covered === 'number') {
        totals[metric].total += entry.total
        totals[metric].covered += entry.covered
      }
    }
  }

  const result = {}
  for (const metric of METRICS) {
    const { covered, total } = totals[metric]
    result[metric] = {
      covered,
      total,
      pct: total > 0 ? (covered / total) * 100 : 0,
    }
  }
  return result
}

export function checkCoverageThresholds(coverageSummary, thresholds = DEFAULT_COVERAGE_THRESHOLDS, rootDir = process.cwd()) {
  const groups = []
  let ok = true
  for (const [dirPrefix, required] of Object.entries(thresholds)) {
    const measured = aggregateCoverage(coverageSummary, dirPrefix, rootDir)
    const failures = []
    for (const metric of METRICS) {
      const need = Number(required[metric] ?? 0)
      const pct = measured[metric].pct
      const total = measured[metric].total
      const pass = total > 0 && pct >= need - 1e-9
      if (!pass) {
        failures.push({ metric, pct: Math.round(pct * 100) / 100, required: need, total })
      }
    }
    if (failures.length > 0) ok = false
    groups.push({ group: dirPrefix, pass: failures.length === 0, failures, measured, required })
  }
  return { ok, groups }
}

export function runCli(argv = process.argv.slice(2), cwd = process.cwd()) {
  const summaryIdx = argv.indexOf('--summary')
  const summaryPath =
    summaryIdx >= 0 && argv[summaryIdx + 1]
      ? path.resolve(cwd, argv[summaryIdx + 1])
      : path.resolve(cwd, 'coverage', 'coverage-summary.json')

  if (!fs.existsSync(summaryPath)) {
    console.error(`Coverage summary not found: ${summaryPath}. Run \`npm run test:coverage\` first.`)
    return 1
  }

  let summary
  try {
    summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'))
  } catch (err) {
    console.error(`Failed to parse coverage summary: ${err instanceof Error ? err.message : String(err)}`)
    return 1
  }

  const report = checkCoverageThresholds(summary, DEFAULT_COVERAGE_THRESHOLDS, cwd)
  for (const g of report.groups) {
    const parts = METRICS.map((m) => `${m}=${g.measured[m].pct.toFixed(2)}% (need >=${g.required[m]})`).join(', ')
    console.log(`${g.pass ? 'OK' : 'FAIL'} ${g.group}: ${parts}`)
    for (const f of g.failures) {
      console.error(`  - ${g.group} ${f.metric}: ${f.pct}% < ${f.required}% (total=${f.total})`)
    }
  }
  return report.ok ? 0 : 1
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
const currentPath = fileURLToPath(import.meta.url)
if (invokedPath && path.resolve(currentPath) === invokedPath) {
  process.exitCode = runCli()
}
