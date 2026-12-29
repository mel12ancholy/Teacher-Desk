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

function readLocale(lng: string): LocaleDict {
  const filePath = path.resolve(process.cwd(), 'packages/i18n/src/locales', lng, 'attendance.json')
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
      if (node.type === 1 && values[node.value] === undefined) values[node.value] = 'sample'
      else if (node.type === 2) values[node.value] = 12
      else if ((node.type === 3 || node.type === 4) && values[node.value] === undefined) {
        values[node.value] = new Date(Date.UTC(2026, 5, 30, 12, 0, 0))
      } else if (node.type === 5 && values[node.value] === undefined) {
        values[node.value] = Object.keys(node.options ?? {})[0] ?? 'other'
      } else if (node.type === 6) values[node.value] = 1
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

describe('attendance locale files parity and ICU quality', () => {
  it('has identical flat key sets, non-empty values and matching ICU argument signatures', () => {
    const zh = readLocale('zh-CN')
    const en = readLocale('en-US')
    const zhKeys = Object.keys(zh).sort()
    const enKeys = Object.keys(en).sort()
    expect(enKeys).toEqual(zhKeys)
    expect(zhKeys.length).toBeGreaterThanOrEqual(100)

    for (const key of zhKeys) {
      const zhVal = zh[key]
      const enVal = en[key]
      expect(typeof zhVal, `${key} zh type`).toBe('string')
      expect(typeof enVal, `${key} en type`).toBe('string')
      expect(zhVal.trim().length, `${key} zh non-empty`).toBeGreaterThan(0)
      expect(enVal.trim().length, `${key} en non-empty`).toBeGreaterThan(0)
      expect(zhVal.startsWith('{') && zhVal.endsWith('}')).toBe(false)
      expect(() => parse(zhVal, { ignoreTag: true }), `${key} zh ICU`).not.toThrow()
      expect(() => parse(enVal, { ignoreTag: true }), `${key} en ICU`).not.toThrow()
      expect(signatureOf(enVal), `${key} ICU signature`).toBe(signatureOf(zhVal))
    }
  })

  it('keeps en-US free of Chinese, bare-key placeholders, $t nesting and plural suffix keys', () => {
    const zh = readLocale('zh-CN')
    const en = readLocale('en-US')
    for (const [key, value] of Object.entries(zh)) {
      expect(/_(?:zero|one|two|few|many|other)$/.test(key), `${key} plural suffix`).toBe(false)
      expect(value.includes('$t(')).toBe(false)
      expect(typeof en[key]).toBe('string')
    }
    for (const [key, value] of Object.entries(en)) {
      expect(/[\u3400-\u4dbf\u4e00-\u9fff]/.test(value), `${key} no Chinese`).toBe(false)
      expect(value.includes('$t(')).toBe(false)
      if (value === key && value.length > 2) {
        expect(['ID', 'OK', 'Excel']).toContain(value)
      }
    }
  })

  it('smoke-formats every message in both locales with IntlMessageFormat', () => {
    for (const [lng, dict] of [['zh-CN', readLocale('zh-CN')], ['en-US', readLocale('en-US')]] as const) {
      for (const [key, template] of Object.entries(dict)) {
        const mf = new IntlMessageFormat(template, lng, undefined, { ignoreTag: true })
        const ast = mf.getAst() as unknown as AstNode[]
        const values: Record<string, unknown> = {}
        fillDummyValues(ast, values)
        const formatted = mf.format(values)
        expect(typeof formatted, `${lng}:${key}`).toBe('string')
        expect(String(formatted).trim().length, `${lng}:${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('registers attendance namespace in runtime i18n with ICU interpolation in both locales', async () => {
    ensureI18nInitialized('zh-CN')
    await i18n.changeLanguage('zh-CN')
    expect(i18n.getResourceBundle('zh-CN', 'attendance')).toBeTruthy()
    expect(i18n.getResourceBundle('en-US', 'attendance')).toBeTruthy()

    expect(i18n.t('attendance:pageTitle')).toBe('考勤管理')
    expect(i18n.t('attendance:statusPresent')).toBe('出勤')
    expect(i18n.t('attendance:statusAbsent')).toBe('缺勤')
    expect(i18n.t('attendance:statusLate')).toBe('迟到')
    expect(i18n.t('attendance:statusLeave')).toBe('请假')
    expect(i18n.t('attendance:deleteConfirmMessage')).toBe('确定删除该考勤记录吗?')
    expect(i18n.t('attendance:exportSuccessCount', { count: 5 })).toBe('成功导出 5 条考勤记录')
    expect(i18n.t('attendance:batchPartialWarning', { success: 3, failed: 2 })).toContain('3')
    expect(i18n.t('attendance:batchPartialWarning', { success: 3, failed: 2 })).toContain('2')

    await i18n.changeLanguage('en-US')
    expect(i18n.t('attendance:pageTitle')).toBe('Attendance Management')
    expect(i18n.t('attendance:statusPresent')).toBe('Present')
    expect(i18n.t('attendance:exportSuccessCount', { count: 5 })).toBe('Exported 5 attendance records')
    await i18n.changeLanguage('zh-CN')
  })

  it('explicitly keeps all five dynamic importSkip reason keys in both zh-CN and en-US', () => {
    const zh = readLocale('zh-CN')
    const en = readLocale('en-US')
    const dynamicKeys = [
      'importSkipMissingStudentNo',
      'importSkipNameMismatch',
      'importSkipDateMissing',
      'importSkipDateInvalid',
      'importSkipStatusInvalid',
    ] as const
    for (const key of dynamicKeys) {
      expect(typeof zh[key], `${key} zh type`).toBe('string')
      expect(zh[key].trim().length, `${key} zh non-empty`).toBeGreaterThan(0)
      expect(typeof en[key], `${key} en type`).toBe('string')
      expect(en[key].trim().length, `${key} en non-empty`).toBeGreaterThan(0)
    }
  })
})
