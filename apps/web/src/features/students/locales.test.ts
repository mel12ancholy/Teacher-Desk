import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@formatjs/icu-messageformat-parser'
import IntlMessageFormat from 'intl-messageformat'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'

const NAMESPACES = ['classes', 'students', 'teachers'] as const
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

const LITERAL_TAG_TOKEN = /<\/?([A-Za-z][A-Za-z0-9_-]*|[0-9]+)>/g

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
    if (node.type === 0 && typeof node.value === 'string') {
      for (const match of node.value.matchAll(LITERAL_TAG_TOKEN)) {
        tags.add(match[1])
        types.add(`tag:${match[1]}:tag`)
      }
    }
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

afterEach(async () => {
  if (i18n.isInitialized && i18n.language !== 'zh-CN') {
    await i18n.changeLanguage('zh-CN')
  }
})

describe('Task 7 locale files parity and ICU quality', () => {
  it('has identical key sets, non-empty flat string values and matching ICU signatures for all 3 namespaces', () => {
    for (const ns of NAMESPACES) {
      const zh = readLocale('zh-CN', ns)
      const en = readLocale('en-US', ns)
      const zhKeys = Object.keys(zh).sort()
      const enKeys = Object.keys(en).sort()
      expect(enKeys, `${ns} key parity`).toEqual(zhKeys)
      expect(zhKeys.length).toBeGreaterThan(10)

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

  it('keeps en-US free of Chinese, key placeholders, $t nesting and plural-suffix keys in both locales', () => {
    for (const ns of NAMESPACES) {
      const zh = readLocale('zh-CN', ns)
      const en = readLocale('en-US', ns)
      for (const [key, value] of Object.entries(zh)) {
        expect(/_(?:zero|one|two|few|many|other)$/.test(key), `${ns}:${key} no suffix`).toBe(false)
        expect(value.includes('$t('), `${ns}:${key} zh no $t`).toBe(false)
        expect(typeof value).toBe('string')
      }
      for (const [key, value] of Object.entries(en)) {
        expect(/[\u3400-\u4dbf\u4e00-\u9fff]/.test(value), `${ns}:${key} no Chinese`).toBe(false)
        expect(value.includes('$t('), `${ns}:${key} en no $t`).toBe(false)
        if (value === key && value.length > 2) {
          expect(['ID', 'OK', 'Excel']).toContain(value)
        }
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

  it('registers all 3 namespaces in i18n runtime resources with working ICU interpolation', async () => {
    ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    for (const ns of NAMESPACES) {
      expect(i18n.getResourceBundle('zh-CN', ns)).toBeTruthy()
      expect(i18n.getResourceBundle('en-US', ns)).toBeTruthy()
    }
    expect(i18n.t('classes:pageTitle')).toBe('班级管理')
    expect(i18n.t('students:batchEditButton', { count: 3 })).toBe('批量修改 (3)')
    expect(i18n.t('teachers:pageTitle')).toBe('任课教师管理')

    await i18n.changeLanguage('en-US')
    expect(i18n.t('classes:pageTitle')).toBe('Class Management')
    expect(i18n.t('students:batchEditButton', { count: 3 })).toBe('Batch Edit (3)')
    expect(i18n.t('teachers:pageTitle')).toBe('Teacher Management')
    await i18n.changeLanguage('zh-CN')
  })

  it('defines students listSeparator per locale and removes the unused rowError key', () => {
    const zh = readLocale('zh-CN', 'students')
    const en = readLocale('en-US', 'students')
    expect(zh.listSeparator).toBe('、')
    expect(en.listSeparator).toBe(', ')
    expect('rowError' in zh).toBe(false)
    expect('rowError' in en).toBe(false)
  })
})
