import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@formatjs/icu-messageformat-parser'
import IntlMessageFormat from 'intl-messageformat'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'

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

const DYNAMIC_STATUS_KEYS = [
  'dueStatusArchived',
  'dueStatusOverdue',
  'dueStatusDueSoon',
  'dueStatusOngoing',
  'dueStatusNoDue',
  'remainingOverdue',
  'remainingHours',
  'remainingDays',
]

function readLocale(lng: string, ns: string): LocaleDict {
  const filePath = path.resolve(process.cwd(), 'packages/i18n/src/locales', lng, `${ns}.json`)
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as LocaleDict
}

function collectVars(nodes: AstNode[], names: Set<string>, types: Set<string>): void {
  for (const node of nodes) {
    if (node.type >= 1 && node.type <= 6 && typeof node.value === 'string') {
      names.add(node.value)
      types.add(`${node.value}:${TYPE_NAMES[node.type]}`)
    }
    if (node.options) {
      for (const option of Object.values(node.options)) {
        collectVars(option.value ?? [], names, types)
      }
    }
    if (node.children) collectVars(node.children, names, types)
  }
}

function signatureOf(message: string): string {
  const ast = parse(message, { ignoreTag: true }) as unknown as AstNode[]
  const names = new Set<string>()
  const types = new Set<string>()
  collectVars(ast, names, types)
  return JSON.stringify({ names: [...names].sort(), types: [...types].sort() })
}

function fillDummyValues(nodes: AstNode[], values: Record<string, unknown>): void {
  for (const node of nodes) {
    if (node.type >= 1 && node.type <= 6 && typeof node.value === 'string') {
      if (node.type === 1 && values[node.value] === undefined) values[node.value] = 3
      else if (node.type === 2) values[node.value] = 12
      else if (node.type === 3 || node.type === 4) values[node.value] = new Date('2026-12-29T00:00:00Z')
      else if (node.type === 5 && values[node.value] === undefined) {
        values[node.value] = Object.keys(node.options ?? {})[0] ?? 'other'
      } else if (node.type === 6) values[node.value] = 2
    }
    if (node.options) {
      for (const option of Object.values(node.options)) {
        fillDummyValues(option.value ?? [], values)
      }
    }
    if (node.children) fillDummyValues(node.children, values)
  }
}

afterEach(async () => {
  if (i18n.isInitialized && i18n.language !== 'zh-CN') {
    await i18n.changeLanguage('zh-CN')
  }
})

describe('homework locale parity and quality', () => {
  it('has identical flat key sets and matching ICU signatures', () => {
    const zh = readLocale('zh-CN', 'homework')
    const en = readLocale('en-US', 'homework')
    const zhKeys = Object.keys(zh).sort()
    expect(Object.keys(en).sort()).toEqual(zhKeys)
    expect(zhKeys.length).toBeGreaterThan(40)

    for (const key of zhKeys) {
      const zhVal = zh[key]
      const enVal = en[key]
      expect(typeof zhVal).toBe('string')
      expect(typeof enVal).toBe('string')
      expect(zhVal.trim().length).toBeGreaterThan(0)
      expect(enVal.trim().length).toBeGreaterThan(0)
      expect(() => parse(zhVal, { ignoreTag: true }), `zh:${key}`).not.toThrow()
      expect(() => parse(enVal, { ignoreTag: true }), `en:${key}`).not.toThrow()
      expect(signatureOf(enVal), key).toBe(signatureOf(zhVal))
    }
  })

  it('keeps en-US free of Chinese characters, $t nesting, plural suffixes and bare-key values', () => {
    const zh = readLocale('zh-CN', 'homework')
    const en = readLocale('en-US', 'homework')
    for (const value of Object.values(zh)) {
      expect(value.includes('$t(')).toBe(false)
    }
    for (const key of Object.keys(zh)) {
      expect(/_(?:zero|one|two|few|many|other)$/.test(key), key).toBe(false)
    }
    for (const [key, value] of Object.entries(en)) {
      expect(/[\u3400-\u4dbf\u4e00-\u9fff]/.test(value), key).toBe(false)
      expect(value.includes('$t('), key).toBe(false)
      expect(value === key && value.length > 2, key).toBe(false)
    }
  })

  it('smoke-formats every message in both locales without throwing', () => {
    for (const lng of ['zh-CN', 'en-US'] as const) {
      const dict = readLocale(lng, 'homework')
      for (const [key, template] of Object.entries(dict)) {
        const mf = new IntlMessageFormat(template, lng, undefined, { ignoreTag: true })
        const ast = mf.getAst() as unknown as AstNode[]
        const values: Record<string, unknown> = {}
        fillDummyValues(ast, values)
        const out = mf.format(values)
        expect(typeof out, `${lng}:${key}`).toBe('string')
        expect(String(out).trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('registers namespace in runtime i18n and resolves all dynamic status and remaining keys', async () => {
    ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    const zhBundle = i18n.getResourceBundle('zh-CN', 'homework') as LocaleDict
    const enBundle = i18n.getResourceBundle('en-US', 'homework') as LocaleDict
    expect(zhBundle).toBeTruthy()
    expect(enBundle).toBeTruthy()
    for (const key of DYNAMIC_STATUS_KEYS) {
      expect(zhBundle[key], `zh:${key}`).toBeTruthy()
      expect(enBundle[key], `en:${key}`).toBeTruthy()
    }
    expect(i18n.t('homework:remainingHours', { hours: 5 })).toContain('5')
    expect(i18n.t('homework:remainingDays', { days: 3 })).toContain('3')
    await i18n.changeLanguage('en-US')
    expect(String(i18n.t('homework:remainingHours', { hours: 5 }))).toContain('5')
    expect(String(i18n.t('homework:remainingDays', { days: 3 }))).toContain('3')
    await i18n.changeLanguage('zh-CN')
  })
})
