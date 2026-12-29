import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const CHINESE_RE = /[\u4e00-\u9fff]/

export const USER_VISIBLE_ATTRS = Object.freeze([
  'placeholder',
  'title',
  'label',
  'aria-label',
  'alt',
  'description',
  'emptyText',
  'confirmText',
  'cancelText',
  'okText',
  'hint',
  'buttonText',
  'text',
  'suffix',
  'prefix',
  'header',
])

const USER_VISIBLE_ATTR_SET = new Set(USER_VISIBLE_ATTRS)
const DIALOG_FUNCTION_NAMES = new Set(['confirmDialog', 'alertDialog', 'promptDialog'])
const TOAST_METHODS = new Set(['success', 'error', 'warning', 'info'])
const FEEDBACK_OPTION_PROPS = new Set([
  'title',
  'message',
  'description',
  'confirmText',
  'cancelText',
  'placeholder',
])
const EN_SELF_VALUE_ALLOWLIST = new Set(['ID', 'OK', 'Excel', 'Logo', 'GitHub', 'Gitee', 'Bing', 'cpolar'])
// Equivalent to fileURLToPath(new URL('..', import.meta.url)); written via path.resolve so Vite's
// asset plugin does not rewrite `new URL('...', import.meta.url)` into a non-file URL under Vitest.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOT_WHITELIST_DIR_RE = /^(?:scripts|docs|frontend|parent-portal)(?:\/|$)/
const OPTION_LABEL_PROPS = new Set(['label', 'title', 'text'])

function normalizePath(filePath) {
  return String(filePath).replace(/\\/g, '/')
}

export function isWhitelistedFile(filePath, options = {}) {
  const p = normalizePath(filePath)
  if (options.isTest) return true
  if (/(^|\/)node_modules(\/|$)/.test(p)) return true
  if (/(^|\/)dist(\/|$)/.test(p)) return true
  if (/(^|\/)\.cache(\/|$)/.test(p)) return true
  if (/\.(test|spec)\.[cm]?[jt]sx?$/i.test(p)) return true
  const absPath = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(REPO_ROOT, filePath)
  const repoRelPath = normalizePath(path.relative(REPO_ROOT, absPath))
  if (ROOT_WHITELIST_DIR_RE.test(repoRelPath)) return true
  if (/(^|\/)locales\/[^/]+\.json$/i.test(p)) return true
  if (/(^|\/)packages\/i18n(\/|$)/.test(p)) return true
  if (/(^|\/)excelSchema\.ts$/.test(p)) return true
  return false
}

function isSupportedSourceExtension(filePath) {
  return /\.(?:[cm]?[jt]s|[jt]sx)$/i.test(filePath) && !/\.d\.[cm]?ts$/i.test(filePath)
}

function scriptKindForFile(filePath) {
  return /\.[cm]?ts$/i.test(filePath) ? ts.ScriptKind.TS : ts.ScriptKind.TSX
}

function stringNodeHasChinese(node) {
  if (!node) return false
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return CHINESE_RE.test(node.text)
  }
  if (ts.isTemplateExpression(node)) {
    if (CHINESE_RE.test(node.head.text)) return true
    return node.templateSpans.some((span) => CHINESE_RE.test(span.literal.text))
  }
  return false
}

function jsxInitializerHasChinese(initializer) {
  if (!initializer) return false
  if (ts.isStringLiteral(initializer)) {
    return CHINESE_RE.test(initializer.text)
  }
  if (ts.isJsxExpression(initializer) && initializer.expression) {
    return stringNodeHasChinese(initializer.expression)
  }
  return false
}

function propertyNameText(name) {
  if (!name) return null
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text
  return null
}

function objectLiteralFeedbackHasChinese(objExpr) {
  for (const prop of objExpr.properties) {
    if (ts.isPropertyAssignment(prop)) {
      const name = propertyNameText(prop.name)
      if (name && FEEDBACK_OPTION_PROPS.has(name) && stringNodeHasChinese(prop.initializer)) {
        return { found: true, node: prop.initializer }
      }
    }
  }
  return { found: false, node: objExpr }
}

function callKind(node) {
  const expr = node.expression
  if (ts.isIdentifier(expr)) {
    if (expr.text === 'toast') return 'toast'
    if (DIALOG_FUNCTION_NAMES.has(expr.text)) return 'dialog'
    return null
  }
  if (ts.isPropertyAccessExpression(expr)) {
    if (
      ts.isIdentifier(expr.expression) &&
      expr.expression.text === 'toast' &&
      TOAST_METHODS.has(expr.name.text)
    ) {
      return 'toast'
    }
    if (DIALOG_FUNCTION_NAMES.has(expr.name.text)) return 'dialog'
  }
  return null
}

function containsTCall(expr) {
  if (!expr) return false
  if (ts.isCallExpression(expr)) {
    const callee = expr.expression
    if (ts.isIdentifier(callee) && callee.text === 't') return true
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 't') return true
    return false
  }
  if (ts.isParenthesizedExpression(expr)) {
    return containsTCall(expr.expression)
  }
  if (ts.isBinaryExpression(expr)) {
    return containsTCall(expr.left) || containsTCall(expr.right)
  }
  return false
}

function isPlusExpression(node) {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken
}

function collectChineseLiteralsInJsxExpr(node, out) {
  if (!node) return
  // Nested JSX elements have their own JsxExpression/JsxText visited separately by `visit`.
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return
  if (stringNodeHasChinese(node)) {
    out.push(node)
    return
  }
  ts.forEachChild(node, (child) => collectChineseLiteralsInJsxExpr(child, out))
}

function collectOptionLabelChineseProps(node, out) {
  if (!node) return
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return
  if (ts.isObjectLiteralExpression(node)) {
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop)) continue
      const name = propertyNameText(prop.name)
      if (name && OPTION_LABEL_PROPS.has(name) && stringNodeHasChinese(prop.initializer)) {
        out.push({ prop, name })
      }
    }
  }
  ts.forEachChild(node, (child) => collectOptionLabelChineseProps(child, out))
}

/**
 * Pure AST checker. Returns an array of findings:
 *   { filePath, line, column, rule, message }
 * All line and column numbers are 1-based. Empty array means clean.
 */
export function checkSources(files, options = {}) {
  const findings = []

  for (const file of files ?? []) {
    const { filePath, text } = file
    if (isWhitelistedFile(filePath, options)) continue
    if (!isSupportedSourceExtension(filePath)) continue

    const sourceFile = ts.createSourceFile(filePath, text ?? '', ts.ScriptTarget.Latest, true, scriptKindForFile(filePath))

    const pushFinding = (node, rule, message) => {
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
      findings.push({
        filePath,
        line: line + 1,
        column: character + 1,
        rule,
        message,
      })
    }

    const visit = (node) => {
      if (ts.isJsxText(node) && CHINESE_RE.test(node.text)) {
        pushFinding(node, 'jsx-chinese', `Hardcoded Chinese JSX text: ${node.text.trim()}`)
      }

      if (
        ts.isJsxExpression(node) &&
        node.expression &&
        node.parent &&
        (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
      ) {
        const literals = []
        collectChineseLiteralsInJsxExpr(node.expression, literals)
        for (const lit of literals) {
          pushFinding(
            lit,
            'jsx-chinese',
            `Hardcoded Chinese in JSX expression: ${lit.getText(sourceFile).slice(0, 40)}`,
          )
        }
      }

      if (ts.isJsxAttribute(node)) {
        const attrName = propertyNameText(node.name)
        if (attrName && USER_VISIBLE_ATTR_SET.has(attrName) && jsxInitializerHasChinese(node.initializer)) {
          pushFinding(node, 'attr-chinese', `Hardcoded Chinese in JSX attribute "${attrName}"`)
        }
        if (node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          const optionProps = []
          collectOptionLabelChineseProps(node.initializer.expression, optionProps)
          for (const { prop, name } of optionProps) {
            pushFinding(prop, 'attr-chinese', `Hardcoded Chinese in JSX option property "${name}"`)
          }
        }
      }

      if (ts.isCallExpression(node)) {
        const kind = callKind(node)
        if (kind) {
          for (const arg of node.arguments) {
            let match = null
            if (stringNodeHasChinese(arg)) {
              match = { node: arg }
            } else if (ts.isObjectLiteralExpression(arg)) {
              const objMatch = objectLiteralFeedbackHasChinese(arg)
              if (objMatch.found) match = objMatch
            }
            if (match) {
              pushFinding(match.node, 'feedback-chinese', 'Hardcoded Chinese in toast/dialog options')
              break
            }
          }
        }
      }

      if (isPlusExpression(node)) {
        const parentIsPlus = node.parent && isPlusExpression(node.parent)
        if (!parentIsPlus && (containsTCall(node.left) || containsTCall(node.right))) {
          pushFinding(node, 't-concat', 'Do not concatenate t(...) calls or strings with +; use an ICU message with variables')
        }
      }

      ts.forEachChild(node, visit)
    }

    visit(sourceFile)
  }

  return findings
}

/**
 * Checks en-US locale resources for Chinese characters or untranslated values identical to the key.
 */
export function checkEnglishResources(enUsByNs, filePathPrefix = 'packages/i18n/src/locales/en-US') {
  const findings = []
  for (const [ns, messages] of Object.entries(enUsByNs ?? {})) {
    for (const [key, value] of Object.entries(messages ?? {})) {
      if (typeof value !== 'string') continue
      const filePath = `${filePathPrefix}/${ns}.json`
      if (CHINESE_RE.test(value)) {
        findings.push({
          filePath,
          line: 1,
          column: 1,
          rule: 'en-us-chinese',
          message: `en-US value for "${ns}:${key}" contains Chinese characters`,
        })
      } else if (value === key && value.length > 2 && !EN_SELF_VALUE_ALLOWLIST.has(value)) {
        findings.push({
          filePath,
          line: 1,
          column: 1,
          rule: 'en-us-key-placeholder',
          message: `en-US value for "${ns}:${key}" equals the key string (untranslated placeholder)`,
        })
      }
    }
  }
  return findings
}

function walkSourceFiles(dir, out) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.cache') continue
      walkSourceFiles(full, out)
    } else if (entry.isFile() && isSupportedSourceExtension(full) && !isWhitelistedFile(full)) {
      out.push(full)
    }
  }
}

export function collectSourceFiles(targets, cwd = process.cwd()) {
  const out = []
  for (const target of targets ?? []) {
    const resolved = path.isAbsolute(target) ? target : path.resolve(cwd, target)
    let stat
    try {
      stat = fs.statSync(resolved)
    } catch {
      continue
    }
    if (stat.isDirectory()) {
      walkSourceFiles(resolved, out)
    } else if (stat.isFile() && isSupportedSourceExtension(resolved)) {
      out.push(resolved)
    }
  }
  return [...new Set(out)].sort()
}

function parseScopeArgs(argv, defaultScopes) {
  const scopes = []
  let explicit = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--scope') {
      explicit = true
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        scopes.push(argv[i + 1])
        i += 1
      }
    } else if (arg.startsWith('--scope=')) {
      explicit = true
      scopes.push(arg.slice('--scope='.length))
    }
  }
  return explicit ? scopes : defaultScopes
}

function readJsonFilesFromDir(dir) {
  const result = {}
  if (!fs.existsSync(dir)) return result
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    result[file.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
  }
  return result
}

export function runCheckCli(argv = process.argv.slice(2), cwd = process.cwd()) {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url))
  const defaultLocalesDir = path.resolve(scriptDir, '../packages/i18n/src/locales')
  const scopes = parseScopeArgs(argv, ['apps/web/src', 'apps/parent/src', 'packages/ui/src', 'packages/shared/src'])
  const hasExplicitScope = argv.some((a) => a === '--scope' || a.startsWith('--scope='))
  const files = collectSourceFiles(scopes, cwd).map((fullPath) => ({
    filePath: normalizePath(path.relative(cwd, fullPath)) || normalizePath(fullPath),
    text: fs.readFileSync(fullPath, 'utf8'),
  }))

  const findings = checkSources(files)

  // Run locale placeholder quality gate on default (unscoped) runs so slice --scope checks stay scoped to their code.
  if (!hasExplicitScope && fs.existsSync(defaultLocalesDir)) {
    findings.push(
      ...checkEnglishResources(readJsonFilesFromDir(path.join(defaultLocalesDir, 'en-US'))),
    )
  }

  for (const f of findings) {
    process.stdout.write(`${f.filePath}:${f.line}:${f.column} [${f.rule}] ${f.message}\n`)
  }
  process.stdout.write(
    `[i18n:check] Checked ${files.length} source files: ${findings.length === 0 ? 'OK (0 violations)' : `${findings.length} violation(s)`}\n`,
  )
  return findings
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const findings = runCheckCli()
  process.exitCode = findings.length > 0 ? 1 : 0
}
