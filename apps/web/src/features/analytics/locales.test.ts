import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@formatjs/icu-messageformat-parser'
import IntlMessageFormat from 'intl-messageformat'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'

const NAMESPACES = ['analytics', 'dashboard'] as const
const LOCALES = ['zh-CN', 'en-US'] as const

type LocaleDict = Record<string, string>

type AstNode = {
  type: number
  value?: string
  options?: Record<string, { value?: AstNode[] }>
  children?: AstNode[]
}

const TYPE_NAMES: Record<number, string> = {
  1: 'argument',
  2: 'number',
  3: 'date',
  4: 'time',
  5: 'select',
  6: 'plural',
  8: 'tag',
}

function readLocale(lng: string, ns: string): LocaleDict {
  const filePath = path.resolve(process.cwd(), 'packages/i18n/src/locales', lng, `${ns}.json`)
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as LocaleDict
}

function collectVars(
  nodes: AstNode[],
  names: Set<string>,
  types: Set<string>,
  tags: Set<string>,
): void {
  for (const node of nodes) {
    if (node.type === 8 && typeof node.value === 'string') {
      tags.add(node.value)
      types.add(`tag:${node.value}:tag`)
    }
    if (node.type >= 1 && node.type <= 6 && typeof node.value === 'string') {
      names.add(node.value)
      types.add(`${node.value}:${TYPE_NAMES[node.type]}`)
    }
    if (node.options) {
      for (const option of Object.values(node.options)) {
        collectVars(option.value ?? [], names, types, tags)
      }
    }
    if (node.children) {
      collectVars(node.children, names, types, tags)
    }
  }
}

function signatureOf(message: string): string {
  const ast = parse(message, { ignoreTag: true }) as unknown as AstNode[]
  const names = new Set<string>()
  const types = new Set<string>()
  const tags = new Set<string>()
  collectVars(ast, names, types, tags)
  return JSON.stringify({
    names: [...names].sort(),
    types: [...types].sort(),
    tags: [...tags].sort(),
  })
}

function fillDummyValues(
  nodes: AstNode[],
  values: Record<string, unknown>,
  countValue: number,
): void {
  for (const node of nodes) {
    if (node.type >= 1 && node.type <= 6 && typeof node.value === 'string') {
      if (node.type === 1 && values[node.value] === undefined) values[node.value] = 'sample'
      else if (node.type === 2) values[node.value] = 12
      else if ((node.type === 3 || node.type === 4) && values[node.value] === undefined) {
        values[node.value] = new Date(Date.UTC(2026, 5, 30, 12, 0, 0))
      } else if (node.type === 5 && values[node.value] === undefined) {
        values[node.value] = Object.keys(node.options ?? {})[0] ?? 'other'
      } else if (node.type === 6) values[node.value] = countValue
    }
    if (node.options) {
      for (const option of Object.values(node.options)) {
        fillDummyValues(option.value ?? [], values, countValue)
      }
    }
    if (node.children) fillDummyValues(node.children, values, countValue)
  }
}

function walkFeatureSources(dir: string, out: string[] = []): string[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue
      walkFeatureSources(full, out)
    } else if (
      entry.isFile() &&
      /\.(?:ts|tsx)$/.test(entry.name) &&
      !/\.(?:test|spec)\.[jt]sx?$/.test(entry.name) &&
      !entry.name.endsWith('.d.ts')
    ) {
      out.push(full)
    }
  }
  return out
}

afterEach(async () => {
  if (i18n.isInitialized && i18n.language !== 'zh-CN') {
    await i18n.changeLanguage('zh-CN')
  }
})

describe('Task 10 locale files parity and ICU quality', () => {
  it('has identical key sets, non-empty flat string values and matching ICU signatures', () => {
    for (const ns of NAMESPACES) {
      const zh = readLocale('zh-CN', ns)
      const en = readLocale('en-US', ns)
      const zhKeys = Object.keys(zh).sort()
      const enKeys = Object.keys(en).sort()
      expect(enKeys, `${ns} key parity`).toEqual(zhKeys)
      expect(zhKeys.length, `${ns} meaningful key count`).toBeGreaterThan(60)

      for (const key of zhKeys) {
        const zhVal = zh[key]
        const enVal = en[key]
        expect(typeof zhVal, `${ns}:${key} zh type`).toBe('string')
        expect(typeof enVal, `${ns}:${key} en type`).toBe('string')
        expect(zhVal.trim().length, `${ns}:${key} zh non-empty`).toBeGreaterThan(0)
        expect(enVal.trim().length, `${ns}:${key} en non-empty`).toBeGreaterThan(0)

        expect(() => parse(zhVal, { ignoreTag: true }), `${ns}:${key} zh ICU parse`).not.toThrow()
        expect(() => parse(enVal, { ignoreTag: true }), `${ns}:${key} en ICU parse`).not.toThrow()
        expect(signatureOf(enVal), `${ns}:${key} ICU arg/tag signature`).toBe(signatureOf(zhVal))
      }
    }
  })

  it('keeps en-US free of Chinese, key placeholders, $t nesting and plural-suffix keys', () => {
    for (const ns of NAMESPACES) {
      const zh = readLocale('zh-CN', ns)
      const en = readLocale('en-US', ns)
      for (const [key, value] of Object.entries(zh)) {
        expect(/_(?:zero|one|two|few|many|other)$/.test(key), `${ns}:${key} no suffix`).toBe(false)
        expect(value.includes('$t('), `${ns}:${key} zh no $t`).toBe(false)
      }
      for (const [key, value] of Object.entries(en)) {
        expect(/[\u3400-\u4dbf\u4e00-\u9fff]/.test(value), `${ns}:${key} no Chinese`).toBe(false)
        expect(value.includes('$t('), `${ns}:${key} en no $t`).toBe(false)
        expect(value === key, `${ns}:${key} en value differs from key`).toBe(false)
      }
    }
  })

  it('smoke-formats every message in both locales at count 1 and count 2 without throwing', () => {
    for (const ns of NAMESPACES) {
      for (const lng of LOCALES) {
        const dict = readLocale(lng, ns)
        for (const [key, template] of Object.entries(dict)) {
          const mf = new IntlMessageFormat(template, lng, undefined, { ignoreTag: true })
          const ast = mf.getAst() as unknown as AstNode[]
          for (const countValue of [1, 2]) {
            const values: Record<string, unknown> = {}
            fillDummyValues(ast, values, countValue)
            const formatted = mf.format(values)
            expect(typeof formatted, `${lng}:${ns}:${key} formatted string`).toBe('string')
            expect(String(formatted).trim().length).toBeGreaterThan(0)
          }
        }
      }
    }
  })

  it('registers analytics and dashboard namespaces in i18n runtime resources', async () => {
    ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    for (const ns of NAMESPACES) {
      expect(i18n.getResourceBundle('zh-CN', ns)).toBeTruthy()
      expect(i18n.getResourceBundle('en-US', ns)).toBeTruthy()
    }
    expect(i18n.t('analytics:pageTitle')).toBe('成绩分析')
    expect(i18n.t('dashboard:pageTitle')).toBe('数据仪表盘')
    expect(i18n.t('analytics:criticalTag', { name: '张三', score: 88.2, gap: 1.8 })).toBe(
      '张三 88.2（差 1.8）',
    )

    await i18n.changeLanguage('en-US')
    expect(i18n.t('analytics:pageTitle')).toBe('Score Analysis')
    expect(i18n.t('dashboard:pageTitle')).toBe('Dashboard')
    await i18n.changeLanguage('zh-CN')
  })

  it('uses only existing literal i18n keys in non-test feature source files', () => {
    const featureDirs: Array<{ dir: string; ns: string }> = [
      { dir: path.resolve(process.cwd(), 'apps/web/src/features/analytics'), ns: 'analytics' },
      { dir: path.resolve(process.cwd(), 'apps/web/src/features/dashboard'), ns: 'dashboard' },
    ]
    const tCallPattern = /\bt\(\s*['"]([^'"]+)['"]/g
    const templateTCallPattern = /\bt\(\s*`/
    let scannedFiles = 0
    let totalUsedKeys = 0

    for (const { dir, ns } of featureDirs) {
      const zhOwn = readLocale('zh-CN', ns)
      const enOwn = readLocale('en-US', ns)
      const files = walkFeatureSources(dir)
      for (const file of files) {
        scannedFiles += 1
        const text = fs.readFileSync(file, 'utf-8')
        expect(templateTCallPattern.test(text), `${file} no template literal t() key`).toBe(false)
        const usedKeys: string[] = []
        for (const match of text.matchAll(tCallPattern)) {
          usedKeys.push(match[1])
        }
        totalUsedKeys += usedKeys.length
        for (const fullKey of usedKeys) {
          const colonIdx = fullKey.indexOf(':')
          const targetNs = colonIdx >= 0 ? fullKey.slice(0, colonIdx) : ns
          const key = colonIdx >= 0 ? fullKey.slice(colonIdx + 1) : fullKey
          const zhDict = targetNs === ns ? zhOwn : readLocale('zh-CN', targetNs)
          const enDict = targetNs === ns ? enOwn : readLocale('en-US', targetNs)
          expect(Object.prototype.hasOwnProperty.call(zhDict, key), `${file} zh key ${fullKey}`).toBe(true)
          expect(Object.prototype.hasOwnProperty.call(enDict, key), `${file} en key ${fullKey}`).toBe(true)
        }
      }
    }
    expect(scannedFiles).toBeGreaterThanOrEqual(8)
    expect(totalUsedKeys).toBeGreaterThan(80)
  })
})
