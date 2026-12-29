import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@formatjs/icu-messageformat-parser'
import IntlMessageFormat from 'intl-messageformat'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'

const NS = 'scores'
const LOCALES = ['zh-CN', 'en-US'] as const
const CHINESE_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/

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

function readLocale(lng: string): LocaleDict {
  const filePath = path.resolve(process.cwd(), 'packages/i18n/src/locales', lng, `${NS}.json`)
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as LocaleDict
}

function collectVars(nodes: AstNode[], names: Set<string>, types: Set<string>): void {
  for (const node of nodes) {
    if (node.type >= 1 && node.type <= 6 && typeof node.value === 'string') {
      names.add(node.value)
      types.add(`${node.value}:${TYPE_NAMES[node.type]}`)
    }
    if (node.options) {
      for (const option of Object.values(node.options)) collectVars(option.value ?? [], names, types)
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
      if (node.type === 1 && values[node.value] === undefined) values[node.value] = 'X'
      else if (node.type === 2) values[node.value] = 12
      else if ((node.type === 3 || node.type === 4) && values[node.value] === undefined) {
        values[node.value] = new Date(Date.UTC(2026, 9, 15, 8, 0, 0))
      } else if (node.type === 5 && values[node.value] === undefined) {
        values[node.value] = Object.keys(node.options ?? {})[0] ?? 'other'
      } else if (node.type === 6) values[node.value] = 2
    }
    if (node.options) {
      for (const option of Object.values(node.options)) fillDummyValues(option.value ?? [], values)
    }
    if (node.children) fillDummyValues(node.children, values)
  }
}

afterEach(async () => {
  if (i18n.isInitialized && i18n.language !== 'zh-CN') {
    await i18n.changeLanguage('zh-CN')
  }
})

describe('scores locale files parity and ICU quality', () => {
  it('has 100% identical flat key sets with non-empty string values and matching ICU signatures', () => {
    const zh = readLocale('zh-CN')
    const en = readLocale('en-US')
    const zhKeys = Object.keys(zh).sort()
    const enKeys = Object.keys(en).sort()
    expect(enKeys).toEqual(zhKeys)
    expect(zhKeys.length).toBeGreaterThan(80)

    for (const key of zhKeys) {
      const zhVal = zh[key]
      const enVal = en[key]
      expect(typeof zhVal, `${key} zh string`).toBe('string')
      expect(typeof enVal, `${key} en string`).toBe('string')
      expect(zhVal.trim().length, `${key} zh non-empty`).toBeGreaterThan(0)
      expect(enVal.trim().length, `${key} en non-empty`).toBeGreaterThan(0)
      expect(() => parse(zhVal, { ignoreTag: true }), `${key} zh ICU parse`).not.toThrow()
      expect(() => parse(enVal, { ignoreTag: true }), `${key} en ICU parse`).not.toThrow()
      expect(signatureOf(enVal), `${key} ICU signature`).toBe(signatureOf(zhVal))
    }
  })

  it('keeps en-US translated (no Chinese, no bare key placeholders) and no plural-suffix keys', () => {
    const zh = readLocale('zh-CN')
    const en = readLocale('en-US')
    for (const [key, value] of Object.entries(zh)) {
      expect(/_(?:zero|one|two|few|many|other)$/.test(key), `${key} no plural suffix`).toBe(false)
      expect(value.includes('$t('), `${key} zh no $t`).toBe(false)
    }
    for (const [key, value] of Object.entries(en)) {
      expect(CHINESE_RE.test(value), `${key} en no Chinese`).toBe(false)
      expect(value.includes('$t('), `${key} en no $t`).toBe(false)
      expect(value === key && value.length > 2, `${key} en not bare key`).toBe(false)
    }
  })

  it('smoke-formats every message in both locales without ICU errors', () => {
    for (const lng of LOCALES) {
      const dict = readLocale(lng)
      for (const [key, template] of Object.entries(dict)) {
        const mf = new IntlMessageFormat(template, lng, undefined, { ignoreTag: true })
        const ast = mf.getAst() as unknown as AstNode[]
        const values: Record<string, unknown> = {}
        fillDummyValues(ast, values)
        const formatted = mf.format(values)
        expect(typeof formatted, `${lng}:${key} formatted string`).toBe('string')
        expect(String(formatted).trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('registers scores namespace in runtime i18n and interpolates core keys in zh-CN and en-US', async () => {
    ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    expect(i18n.getResourceBundle('zh-CN', NS)).toBeTruthy()
    expect(i18n.getResourceBundle('en-US', NS)).toBeTruthy()

    expect(i18n.t('scores:pageTitle')).toBe('成绩管理')
    expect(i18n.t('scores:gradeAvgPendingClick')).toBe('待录入（点击录入）')
    expect(i18n.t('scores:deleteScoreConfirm')).toContain('确定删除')
    expect(i18n.t('scores:fullScoreHint', { fullScore: 120 })).toContain('120')
    expect(i18n.t('scores:batchDeleteConfirmButton', { count: 3 })).toBe('确认删除 3 条')
    expect(i18n.t('scores:saveFilledCount', { count: 2 })).toBe('保存（2 科）')
    expect(
      i18n.t('scores:parseSuccess', { rows: 2, subjects: '语文', count: 3 }),
    ).toContain('语文')

    await i18n.changeLanguage('en-US')
    expect(i18n.t('scores:pageTitle')).toBe('Score Management')
    expect(i18n.t('scores:gradeAvgPendingClick')).toBe('Not entered (click to enter)')
    expect(i18n.t('scores:batchDeleteConfirmButton', { count: 3 })).toBe('Delete 3 records')
    expect(i18n.t('scores:fullScoreHint', { fullScore: 150 })).toContain('150')
    expect(i18n.t('scores:examTypeMidterm')).toBe('Midterm Exam')

    await i18n.changeLanguage('zh-CN')
  })

  it('defines listSeparator per locale for joining matched subject names', () => {
    expect(readLocale('zh-CN').listSeparator).toBe('、')
    expect(readLocale('en-US').listSeparator).toBe(', ')
  })
})
