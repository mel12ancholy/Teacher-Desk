export const METRICS: readonly ['lines', 'statements', 'functions', 'branches']

export interface MetricThresholds {
  lines: number
  statements: number
  functions: number
  branches: number
}

export type CoverageThresholdMap = Record<string, MetricThresholds>

export interface MetricAggregate {
  covered: number
  total: number
  pct: number
}

export interface GroupResult {
  group: string
  pass: boolean
  failures: Array<{ metric: string; pct: number; required: number; total: number }>
  measured: Record<'lines' | 'statements' | 'functions' | 'branches', MetricAggregate>
  required: MetricThresholds
}

export const DEFAULT_COVERAGE_THRESHOLDS: CoverageThresholdMap

export function aggregateCoverage(
  coverageSummary: Record<string, unknown>,
  dirPrefix: string,
  rootDir?: string,
): Record<'lines' | 'statements' | 'functions' | 'branches', MetricAggregate>

export function checkCoverageThresholds(
  coverageSummary: Record<string, unknown>,
  thresholds?: CoverageThresholdMap,
  rootDir?: string,
): { ok: boolean; groups: GroupResult[] }

export function runCli(argv?: string[], cwd?: string): number
