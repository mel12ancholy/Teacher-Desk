import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { isWhitelistedFile } from './i18n_check.mjs'

const DEFAULT_NS = 'common'
const MANAGED_LOCALES = ['zh-CN', 'en-US']

function isUseTranslationCall(node) {
  if (!ts.isCallExpression(node)) return false
  const expr = node.expression
  if (ts.isIdentifier(expr) && expr.text === 'useTranslation') return true
  if (ts.isPropertyAccessExpression(expr) && expr.name.text === 'useTranslation') return true
  return false
}

function namespaceFromUseTranslationCall(call) {
  const first = call.arguments[0]
  if (!first) return DEFAULT_NS
  if (ts.isStringLiteral(first) && first.text.trim()) return first.text.trim()
  if (ts.isArrayLiteralExpression(first)) {
    const firstEl = first.elements[0]
    if (firstEl && ts.isStringLiteral(firstEl) && firstEl.text.trim()) return firstEl.text.trim()
  }
  return DEFAULT_NS
}

function propertyNameText(nameNode) {
  if (ts.isIdentifier(nameNode) || ts.isStringLiteral(nameNode)) return nameNode.text
  return null
}

function bindingPatternHasName(name, localName) {
  if (!name) return false
  if (ts.isIdentifier(name)) return name.text === localName
  if (ts.isObjectBindingPattern(name)) {
    return name.elements.some((el) => bindingPatternHasName(el.name, localName))
  }
  if (ts.isArrayBindingPattern(name)) {
    return name.elements.some(
      (el) => ts.isBindingElement(el) && bindingPatternHasName(el.name, localName),
    )
  }
  return false
}

function findBindingInStatements(statements, localName) {
  for (const stmt of statements) {
    if (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) {
      if (stmt.name && stmt.name.text === localName) return { kind: 'shadowed' }
      continue
    }
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      const name = decl.name
      if (ts.isObjectBindingPattern(name)) {
        for (const el of name.elements) {
          if (!bindingPatternHasName(el.name, localName)) continue
          const propName = el.propertyName
            ? propertyNameText(el.propertyName)
            : (ts.isIdentifier(el.name) ? el.name.text : null)
          if (
            propName === 't' &&
            ts.isIdentifier(el.name) &&
            el.name.text === localName &&
            decl.initializer &&
            isUseTranslationCall(decl.initializer)
          ) {
            return {
              kind: 'useTranslation',
              ns: namespaceFromUseTranslationCall(decl.initializer),
            }
          }
          return { kind: 'shadowed' }
        }
      } else if (ts.isIdentifier(name) && name.text === localName) {
        if (decl.initializer && isUseTranslationCall(decl.initializer)) {
          return {
            kind: 'useTranslation',
            ns: namespaceFromUseTranslationCall(decl.initializer),
          }
        }
        return { kind: 'shadowed' }
      } else if (bindingPatternHasName(name, localName)) {
        return { kind: 'shadowed' }
      }
    }
  }
  return null
}

/**
 * Resolves lexical binding of `localName` walking outward:
 * - `{ kind: 'useTranslation', ns }` for `const { t } = useTranslation(...)` (or `t: alias`)
 * - `{ kind: 'shadowed' }` when a parameter, function/class declaration, or non-useTranslation
 *   variable/catch declaration shadows the name (stop walking outward, caller must skip the call)
 * - `{ kind: 'unbound' }` when nothing in enclosing scopes declares the name
 */
function resolveTBinding(localName, node) {
  let current = node.parent
  while (current) {
    if (Array.isArray(current.statements)) {
      const found = findBindingInStatements(current.statements, localName)
      if (found) return found
    }
    if (ts.isFunctionLike(current) && current.parameters) {
      if (current.parameters.some((p) => bindingPatternHasName(p.name, localName))) {
        return { kind: 'shadowed' }
      }
    }
    if (
      ts.isCatchClause(current) &&
      current.variableDeclaration &&
      bindingPatternHasName(current.variableDeclaration.name, localName)
    ) {
      return { kind: 'shadowed' }
    }
    current = current.parent
  }
  return { kind: 'unbound' }
}

function isKnownI18nReceiver(expr) {
  if (!ts.isIdentifier(expr)) return false
  return expr.text === 'i18n' || expr.text.endsWith('I18n')
}

function isCallToT(node) {
  if (!ts.isCallExpression(node)) return false
  const expr = node.expression
  if (ts.isPropertyAccessExpression(expr)) {
    return expr.name.text === 't' && isKnownI18nReceiver(expr.expression)
  }
  if (ts.isIdentifier(expr)) {
    const binding = resolveTBinding(expr.text, node)
    if (binding.kind === 'shadowed') return false
    if (expr.text === 't') return true
    return binding.kind === 'useTranslation'
  }
  return false
}

function namespaceForTCall(node) {
  const expr = node.expression
  if (ts.isIdentifier(expr)) {
    const binding = resolveTBinding(expr.text, node)
    return binding.kind === 'useTranslation' ? binding.ns : DEFAULT_NS
  }
  return DEFAULT_NS
}

function scriptKindForFile(filePath) {
  return /\.[cm]?ts$/i.test(filePath) ? ts.ScriptKind.TS : ts.ScriptKind.TSX
}

/**
 * Pure extractor: maps namespace -> sorted unique literal keys.
 * Supports `t('ns:key')`, bound `const { t } = useTranslation('<ns>')` (incl. `t: alias`),
 * default namespace `common` when no binding or `useTranslation()` without args,
 * and `i18n.t(...)` / `<name>I18n.t(...)` (never arbitrary `obj.t(...)`). Skips shadowed `t` calls,
 * dynamic keys (concatenation / template expressions) and `defaultValue` option strings.
 */
export function extractTranslations(files) {
  const byNs = new Map()

  const add = (ns, key) => {
    if (!ns || !key) return
    if (!byNs.has(ns)) byNs.set(ns, new Set())
    byNs.get(ns).add(key)
  }

  for (const file of files ?? []) {
    if (isWhitelistedFile(file.filePath)) continue
    const sourceFile = ts.createSourceFile(
      file.filePath,
      file.text ?? '',
      ts.ScriptTarget.Latest,
      true,
      scriptKindForFile(file.filePath),
    )

    const visit = (node) => {
      if (isCallToT(node)) {
        const first = node.arguments[0]
        if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) {
          const raw = first.text
          const colonIdx = raw.indexOf(':')
          if (colonIdx > 0 && colonIdx < raw.length - 1) {
            add(raw.slice(0, colonIdx), raw.slice(colonIdx + 1))
          } else if (colonIdx < 0 && raw.length > 0) {
            add(namespaceForTCall(node), raw)
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }

  const out = {}
  for (const ns of [...byNs.keys()].sort()) {
    out[ns] = [...byNs.get(ns)].sort()
  }
  return out
}

/**
 * Deterministic ASCII English placeholder derived from a camelCase / snake_case key.
 */
export function humanizeKey(key) {
  const lastSegment = String(key).split('.').pop() || String(key)
  const spaced = lastSegment
    .replace(/[-_]+/g, ' ')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
  const ascii = spaced.replace(/[^\x20-\x7E]/g, '').trim()
  if (!ascii) return 'Label'
  const lower = ascii.toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

/**
 * Non-destructively merges extracted literal keys into locale resources.
 * Existing keys are NEVER overwritten; only missing per-locale entries are appended (sorted).
 * Returns { updated, addedCounts: { 'zh-CN', 'en-US', total } } without mutating inputs.
 */
export function planExtraction(existingResources, extracted) {
  const updated = JSON.parse(JSON.stringify(existingResources ?? {}))
  for (const lng of MANAGED_LOCALES) {
    if (!updated[lng] || typeof updated[lng] !== 'object') updated[lng] = {}
  }

  const addedCounts = { 'zh-CN': 0, 'en-US': 0, total: 0 }
  const namespaces = Object.keys(extracted ?? {}).sort()

  for (const ns of namespaces) {
    const keys = [...new Set(extracted[ns] ?? [])].sort()
    for (const lng of MANAGED_LOCALES) {
      if (!updated[lng][ns] || typeof updated[lng][ns] !== 'object') updated[lng][ns] = {}
    }
    for (const key of keys) {
      if (!(key in updated['zh-CN'][ns])) {
        updated['zh-CN'][ns][key] = key
        addedCounts['zh-CN'] += 1
      }
      if (!(key in updated['en-US'][ns])) {
        updated['en-US'][ns][key] = humanizeKey(key)
        addedCounts['en-US'] += 1
      }
    }
  }

  addedCounts.total = addedCounts['zh-CN'] + addedCounts['en-US']
  return { updated, addedCounts }
}

function readLocaleTree(localesDir) {
  const tree = {}
  for (const lng of MANAGED_LOCALES) {
    const dir = path.join(localesDir, lng)
    if (!fs.existsSync(dir)) continue
    tree[lng] = {}
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
      const ns = file.replace(/\.json$/, '')
      tree[lng][ns] = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    }
  }
  return tree
}

function collectExtractTargets(targets, cwd) {
  const files = []
  const exts = /\.(?:[cm]?[jt]s|[jt]sx)$/i
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.cache') continue
        walk(full)
      } else if (entry.isFile() && exts.test(entry.name) && !isWhitelistedFile(full)) {
        files.push(full)
      }
    }
  }
  for (const target of targets) {
    const resolved = path.isAbsolute(target) ? target : path.resolve(cwd, target)
    if (!fs.existsSync(resolved)) continue
    const stat = fs.statSync(resolved)
    if (stat.isDirectory()) walk(resolved)
    else if (stat.isFile() && exts.test(resolved) && !isWhitelistedFile(resolved)) files.push(resolved)
  }
  return [...new Set(files)].sort()
}

export function runExtractCli(argv = process.argv.slice(2), cwd = process.cwd()) {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url))
  let localesDir = path.resolve(scriptDir, '../packages/i18n/src/locales')
  const scopes = []
  let explicitScope = false
  let dryRun = false

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--locales-dir' && argv[i + 1]) {
      localesDir = path.resolve(cwd, argv[i + 1])
      i += 1
    } else if (arg.startsWith('--locales-dir=')) {
      localesDir = path.resolve(cwd, arg.slice('--locales-dir='.length))
    } else if (arg === '--scope') {
      explicitScope = true
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        scopes.push(argv[i + 1])
        i += 1
      }
    } else if (arg.startsWith('--scope=')) {
      explicitScope = true
      scopes.push(arg.slice('--scope='.length))
    } else if (arg === '--dry-run') {
      dryRun = true
    }
  }

  const targets = explicitScope ? scopes : ['apps/web/src', 'apps/parent/src', 'packages/ui/src']
  const fullPaths = collectExtractTargets(targets, cwd)
  const sourceInputs = fullPaths.map((p) => ({ filePath: p, text: fs.readFileSync(p, 'utf8') }))
  const extracted = extractTranslations(sourceInputs)
  const existing = readLocaleTree(localesDir)
  const plan = planExtraction(existing, extracted)

  const changedFiles = []
  if (!dryRun) {
    for (const lng of MANAGED_LOCALES) {
      const lngDir = path.join(localesDir, lng)
      fs.mkdirSync(lngDir, { recursive: true })
      for (const [ns, messages] of Object.entries(plan.updated[lng] ?? {})) {
        const targetFile = path.join(lngDir, `${ns}.json`)
        const nextText = JSON.stringify(messages, null, 2) + '\n'
        const prevText = fs.existsSync(targetFile) ? fs.readFileSync(targetFile, 'utf8') : null
        if (prevText !== nextText) {
          fs.writeFileSync(targetFile, nextText, 'utf8')
          changedFiles.push(targetFile)
        }
      }
    }
  }

  return { ...plan, changedFiles, scannedFiles: sourceInputs.length }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runExtractCli()
  process.stdout.write(
    `[i18n:extract] Scanned ${result.scannedFiles} files; added zh-CN=${result.addedCounts['zh-CN']}, en-US=${result.addedCounts['en-US']}; updated ${result.changedFiles.length} file(s)\n`,
  )
}
