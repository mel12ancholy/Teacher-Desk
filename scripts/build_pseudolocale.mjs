import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import { printAST } from '@formatjs/icu-messageformat-parser/printer.js'

const ACCENT_MAP = {
  a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý', c: 'ç', n: 'ñ', s: 'š', z: 'ž',
  A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', Y: 'Ý', C: 'Ç', N: 'Ñ', S: 'Š', Z: 'Ž',
}

/**
 * Accents ASCII letters only. Never touches braces, digits, '#', tag names, or quotes.
 */
export function accentLetters(text) {
  return String(text).replace(/[A-Za-z]/g, (ch) => ACCENT_MAP[ch] ?? ch)
}

/**
 * Transforms one literal AST text value, preserving leading/trailing whitespace outside ⟦...⟧.
 * Pure whitespace or punctuation-only literals are left unchanged so ICU layout stays natural.
 */
export function pseudoLiteralValue(value) {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(value)
  if (!match) return value
  const [, lead, core, trail] = match
  if (!core || !/[A-Za-z]/.test(core)) return value
  return `${lead}⟦${accentLetters(core)}⟧${trail}`
}

function transformAst(nodes) {
  return nodes.map((node) => {
    if (node.type === TYPE.literal) {
      return { ...node, value: pseudoLiteralValue(node.value) }
    }
    const next = { ...node }
    if (node.options) {
      const options = {}
      for (const [key, option] of Object.entries(node.options)) {
        options[key] = { ...option, value: transformAst(option.value) }
      }
      next.options = options
    }
    if (Array.isArray(node.children)) {
      next.children = transformAst(node.children)
    }
    return next
  })
}

/**
 * Converts an English ICU message string into an en-XA pseudo message.
 * Uses AST literal nodes (type 0) only: argument names, plural/select option keys,
 * '#' pound elements and tag names are never modified.
 */
export function pseudoMessage(enText) {
  if (typeof enText !== 'string' || enText.length === 0) return enText
  const ast = parse(enText)
  return printAST(transformAst(ast))
}

export function buildPseudoResources(enUsResources) {
  const out = {}
  for (const [ns, messages] of Object.entries(enUsResources ?? {})) {
    const nsOut = {}
    for (const [key, value] of Object.entries(messages ?? {})) {
      nsOut[key] = typeof value === 'string' ? pseudoMessage(value) : value
    }
    out[ns] = nsOut
  }
  return out
}

/**
 * Reads every en-US/*.json namespace from localesDir, writes en-XA/<ns>.json, and removes
 * stale en-XA/*.json files whose namespace no longer exists in en-US.
 */
export function writePseudoLocales(localesDir) {
  const resolved = path.resolve(localesDir)
  const enDir = path.join(resolved, 'en-US')
  const xaDir = path.join(resolved, 'en-XA')
  const enFiles = fs
    .readdirSync(enDir)
    .filter((file) => file.endsWith('.json'))
    .sort()

  fs.mkdirSync(xaDir, { recursive: true })
  const keep = new Set(enFiles)
  for (const existing of fs.readdirSync(xaDir)) {
    if (existing.endsWith('.json') && !keep.has(existing)) {
      fs.rmSync(path.join(xaDir, existing), { force: true })
    }
  }

  const enResources = {}
  for (const file of enFiles) {
    const ns = file.replace(/\.json$/, '')
    enResources[ns] = JSON.parse(fs.readFileSync(path.join(enDir, file), 'utf8'))
  }
  const pseudoResources = buildPseudoResources(enResources)

  for (const file of enFiles) {
    const ns = file.replace(/\.json$/, '')
    fs.writeFileSync(
      path.join(xaDir, file),
      JSON.stringify(pseudoResources[ns], null, 2) + '\n',
      'utf8',
    )
  }

  return { namespaces: enFiles.map((file) => file.replace(/\.json$/, '')), xaDir }
}

export function runPseudoCli(argv = process.argv.slice(2)) {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url))
  const defaultLocalesDir = path.resolve(scriptDir, '../packages/i18n/src/locales')
  let localesDir = defaultLocalesDir
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--locales-dir' && argv[i + 1]) {
      localesDir = path.resolve(argv[i + 1])
      i += 1
    } else if (arg.startsWith('--locales-dir=')) {
      localesDir = path.resolve(arg.slice('--locales-dir='.length))
    }
  }
  const result = writePseudoLocales(localesDir)
  process.stdout.write(
    `[i18n:pseudo] Wrote ${result.namespaces.length} en-XA namespaces (${result.namespaces.join(', ')}) to ${result.xaDir}\n`,
  )
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runPseudoCli()
}
