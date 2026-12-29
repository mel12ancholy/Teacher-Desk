export interface ExtractSourceInput {
  filePath: string
  text: string
}

export type ExtractedMap = Record<string, string[]>

export type LocaleResources = Record<string, Record<string, Record<string, string>>>

export interface ExtractionPlan {
  updated: LocaleResources
  addedCounts: { 'zh-CN': number; 'en-US': number; total: number }
}

export interface ExtractCliResult extends ExtractionPlan {
  changedFiles: string[]
  scannedFiles: number
}

/**
 * Extracts literal translation keys per namespace from source files (sorted, deduplicated).
 * - Recognizes `t('key')`, ``t(`key`)`` (no-substitution), `t('ns:key')` (splits on first `:`),
 *   `const { t } = useTranslation('<ns>')` (incl. `{ t: alias }` aliases) and known i18n instances
 *   `i18n.t(...)` or `<name>I18n.t(...)`. Arbitrary `obj.t('prop')` is NEVER extracted into `common`.
 * - Scope shadowing: if `t` (or alias) is shadowed by a function parameter, `function t(){}`,
 *   non-`useTranslation` `const t = ...`, destructured binding or `catch (t)` in an enclosing scope,
 *   the call is skipped entirely (never misattributed to an outer `useTranslation` namespace or `common`).
 * - `defaultValue` strings in `t('key', { defaultValue: '...' })` are NOT extracted as keys/values
 *   (only `'key'` is extracted; Task 15 supplies real translations manually).
 */
export function extractTranslations(files: ExtractSourceInput[]): ExtractedMap

export function humanizeKey(key: string): string

/**
 * Non-destructively plans missing keys for MANAGED_LOCALES (`zh-CN`, `en-US`) only.
 */
export function planExtraction(
  existingResources: LocaleResources,
  extracted: ExtractedMap,
): ExtractionPlan

/**
 * Scans `.ts/.mts/.cts/.js/.mjs/.cjs/.tsx/.jsx` targets and writes missing keys ONLY for
 * `MANAGED_LOCALES` (`zh-CN`, `en-US`). Other locale directories on disk (e.g. `en-XA`, `fr-FR`)
 * are NEVER read and NEVER written or deleted.
 */
export function runExtractCli(argv?: string[], cwd?: string): ExtractCliResult
