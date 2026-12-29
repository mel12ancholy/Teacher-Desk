export interface CheckSourceInput {
  filePath: string
  text: string
}

/**
 * Finding shape is always { filePath, line, column, rule, message } with 1-based line/column.
 * Source AST `rule` values:
 * - `'jsx-chinese'`: JsxText with Chinese, or Chinese string/template literals (incl. template chunks,
 *   ternaries, binary expressions) inside a JsxExpression directly under JsxElement/JsxFragment.
 *   Position for expression literals is the offending literal/template node `getStart`.
 * - `'attr-chinese'`: USER_VISIBLE_ATTRS JSX attribute strings/templates with Chinese, OR object-literal
 *   properties named exactly `label` / `title` / `text` (case-sensitive) inside a JSX attribute
 *   `JsxExpression` initializer whose string/template initializer has Chinese. Plain non-JSX `.ts`
 *   metadata objects such as `{ title: '...' }` are NOT reported.
 * - `'feedback-chinese'`: toast/dialog call arguments or their feedback option properties with Chinese.
 * - `'t-concat'`: `+` concatenation involving a `t(...)` call.
 * Locale resource `rule` values: `'en-us-chinese'`, `'en-us-key-placeholder'`.
 */
export interface CheckFinding {
  filePath: string
  line: number
  column: number
  rule: string
  message: string
}

export interface CheckOptions {
  isTest?: boolean
  localesDir?: string
  resources?: unknown
}

export const USER_VISIBLE_ATTRS: readonly string[]

/**
 * Whitelist check. `scripts`, `docs`, `frontend`, `parent-portal` match ONLY repository-root-relative
 * prefixes `^(?:scripts|docs|frontend|parent-portal)(/|$)` (computed against REPO_ROOT via
 * `path.relative`, handling absolute paths, relative paths and Windows drive-letter casing).
 * `node_modules`, `dist`, `.cache`, `*.test.*`/`*.spec.*`, `locales/*.json`, `packages/i18n/` and exact
 * basename `excelSchema.ts` exemptions are unchanged.
 */
export function isWhitelistedFile(filePath: string, options?: { isTest?: boolean }): boolean

/**
 * Pure AST checker. Supported extensions: `.ts/.mts/.cts/.js/.mjs/.cjs/.tsx/.jsx` (case-insensitive),
 * excluding `.d.ts`/`.d.mts`/`.d.cts`. Returns [] for clean/whitelisted files.
 */
export function checkSources(files: CheckSourceInput[], options?: CheckOptions): CheckFinding[]

export function checkEnglishResources(
  enUsByNs: Record<string, Record<string, string>>,
  filePathPrefix?: string,
): CheckFinding[]

/**
 * Recursively collects source files matching `.ts/.mts/.cts/.js/.mjs/.cjs/.tsx/.jsx` (excluding `.d.*.ts`).
 */
export function collectSourceFiles(targets: string[], cwd?: string): string[]

export function runCheckCli(argv?: string[], cwd?: string): CheckFinding[]
