import { describe, expect, it } from 'vitest'
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'
import IntlMessageFormat from 'intl-messageformat'
import zhAuth from '../../../../../packages/i18n/src/locales/zh-CN/auth.json'
import enAuth from '../../../../../packages/i18n/src/locales/en-US/auth.json'
import zhUsers from '../../../../../packages/i18n/src/locales/zh-CN/users.json'
import enUsers from '../../../../../packages/i18n/src/locales/en-US/users.json'
import zhPageAccess from '../../../../../packages/i18n/src/locales/zh-CN/page_access.json'
import enPageAccess from '../../../../../packages/i18n/src/locales/en-US/page_access.json'
import zhLogs from '../../../../../packages/i18n/src/locales/zh-CN/logs.json'
import enLogs from '../../../../../packages/i18n/src/locales/en-US/logs.json'

const BUNDLES = [
  { ns: 'auth', zh: zhAuth as Record<string, string>, en: enAuth as Record<string, string> },
  { ns: 'users', zh: zhUsers as Record<string, string>, en: enUsers as Record<string, string> },
  { ns: 'page_access', zh: zhPageAccess as Record<string, string>, en: enPageAccess as Record<string, string> },
  { ns: 'logs', zh: zhLogs as Record<string, string>, en: enLogs as Record<string, string> },
]

function collectSignature(elements: MessageFormatElement[], out: string[]): void {
  for (const el of elements) {
    if (el.type === TYPE.argument || el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) {
      out.push(`arg:${el.value}:${el.type}`)
    } else if (el.type === TYPE.select || el.type === TYPE.plural) {
      const optionKeys = Object.keys(el.options ?? {}).sort()
      out.push(`branch:${el.type}:${el.value}:${optionKeys.join(',')}`)
      for (const key of optionKeys) {
        collectSignature(el.options[key].value, out)
      }
    } else if (el.type === TYPE.tag) {
      out.push(`tag:${el.value}`)
      collectSignature(el.children ?? [], out)
    }
  }
}

function icuSignature(message: string): string {
  const elements = parse(message, { ignoreTag: true })
  const out: string[] = []
  collectSignature(elements, out)
  return out.join('|')
}

function collectDummyValues(
  elements: MessageFormatElement[],
  values: Record<string, unknown>,
  countValue: number,
  sample: string,
): void {
  for (const el of elements) {
    if (el.type === TYPE.argument) {
      if (!(el.value in values)) values[el.value] = sample
    } else if (el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) {
      if (!(el.value in values)) values[el.value] = 12
    } else if (el.type === TYPE.plural) {
      values[el.value] = countValue
      for (const opt of Object.values(el.options ?? {})) {
        collectDummyValues(opt.value, values, countValue, sample)
      }
    } else if (el.type === TYPE.select) {
      const keys = Object.keys(el.options ?? {})
      if (!(el.value in values) && keys.length > 0) values[el.value] = keys[0]
      for (const opt of Object.values(el.options ?? {})) {
        collectDummyValues(opt.value, values, countValue, sample)
      }
    } else if (el.type === TYPE.tag) {
      collectDummyValues(el.children ?? [], values, countValue, sample)
    }
  }
}

const PLURAL_SUFFIX_RE = /_(?:zero|one|two|few|many|other)$/

describe('Task 6 locale parity (auth, users, page_access, logs)', () => {
  it('zh-CN and en-US have identical non-empty flat key sets for all 4 namespaces', () => {
    for (const { ns, zh, en } of BUNDLES) {
      const zhKeys = Object.keys(zh).sort()
      const enKeys = Object.keys(en).sort()
      expect(zhKeys.length, `${ns} should have keys`).toBeGreaterThan(10)
      expect(enKeys, ns).toEqual(zhKeys)
      for (const key of zhKeys) {
        expect(key, `${ns}:${key} flat`).not.toContain('.')
        expect(PLURAL_SUFFIX_RE.test(key), `${ns}:${key} no suffix`).toBe(false)
        expect(typeof zh[key]).toBe('string')
        expect(typeof en[key]).toBe('string')
        expect(zh[key].trim().length).toBeGreaterThan(0)
        expect(en[key].trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('en-US contains no Chinese and no raw $t references or key-name placeholders', () => {
    const allowSelfValue = new Set(['ID', 'OK', 'Excel', 'Logo', 'GitHub', 'Gitee', 'Bing'])
    for (const { ns, zh, en } of BUNDLES) {
      for (const [key, enText] of Object.entries(en)) {
        expect(enText, `${ns}:${key} no Chinese`).not.toMatch(/[\u4e00-\u9fff]/)
        expect(enText, `${ns}:${key} no $t`).not.toContain('$t(')
        expect(zh[key], `${ns}:${key} no $t`).not.toContain('$t(')
        if (enText === key && key.length > 2) {
          expect(allowSelfValue.has(key), `${ns}:${key} key placeholder`).toBe(true)
        }
      }
    }
  })

  it('every message parses with IntlMessageFormat and matches ICU arg/type/option/tag signatures', () => {
    for (const { ns, zh, en } of BUNDLES) {
      for (const key of Object.keys(zh)) {
        expect(() => new IntlMessageFormat(zh[key], 'zh-CN', undefined, { ignoreTag: true }), `${ns}:${key} zh parse`).not.toThrow()
        expect(() => new IntlMessageFormat(en[key], 'en-US', undefined, { ignoreTag: true }), `${ns}:${key} en parse`).not.toThrow()
        expect(icuSignature(zh[key]), `${ns}:${key} signature`).toBe(icuSignature(en[key]))
      }
    }
  })

  it('smoke-formats every message at count=1 and count=2 without throwing or returning raw template', () => {
    for (const { ns, zh, en } of BUNDLES) {
      for (const key of Object.keys(zh)) {
        for (const [locale, template] of [
          ['zh-CN', zh[key]],
          ['en-US', en[key]],
        ] as const) {
          for (const count of [1, 2]) {
            const ast = parse(template, { ignoreTag: true })
            const values: Record<string, unknown> = {}
            collectDummyValues(ast, values, count, locale === 'zh-CN' ? '样例' : 'sample')
            const mf = new IntlMessageFormat(template, locale, undefined, { ignoreTag: true })
            let formatted = ''
            expect(() => {
              formatted = String(mf.format(values))
            }, `${ns}:${key}`).not.toThrow()
            expect(formatted.trim().length).toBeGreaterThan(0)
            if (Object.keys(values).length > 0) {
              expect(formatted).not.toBe(template)
            }
          }
        }
      }
    }
  })
})
