import fs from 'node:fs'
import path from 'node:path'
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'
import IntlMessageFormat from 'intl-messageformat'
import { describe, expect, it } from 'vitest'

const NAMESPACES = ['subjects', 'semesters', 'settings'] as const

function readLocale(locale: 'zh-CN' | 'en-US', ns: string): Record<string, unknown> {
  const filePath = path.resolve(process.cwd(), 'packages', 'i18n', 'src', 'locales', locale, `${ns}.json`)
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>
}

function collectSignature(
  elements: MessageFormatElement[],
  args: Set<string>,
  tags: Set<string>,
  optionsSets: Set<string>,
): void {
  for (const el of elements) {
    if (el.type === TYPE.argument || el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time || el.type === TYPE.select || el.type === TYPE.plural) {
      args.add(`${el.value}:${el.type}`)
    }
    if (el.type === TYPE.tag) {
      tags.add(`tag:${el.value}`)
      collectSignature(el.children, args, tags, optionsSets)
    }
    if (el.type === TYPE.select || el.type === TYPE.plural) {
      optionsSets.add(`${el.value}:${Object.keys(el.options).sort().join('|')}`)
      for (const option of Object.values(el.options)) {
        collectSignature(option.value, args, tags, optionsSets)
      }
    }
  }
}

function signatureFor(message: string, locale: string): { args: string[]; tags: string[]; options: string[]; ast: MessageFormatElement[] } {
  const ast = parse(message)
  const args = new Set<string>()
  const tags = new Set<string>()
  const options = new Set<string>()
  collectSignature(ast, args, tags, options)
  // Validate IntlMessageFormat can also compile it with runtime ignoreTag behavior.
  new IntlMessageFormat(message, locale, undefined, { ignoreTag: true }).getAst()
  return {
    args: [...args].sort(),
    tags: [...tags].sort(),
    options: [...options].sort(),
    ast,
  }
}

describe('Task 8 locale JSON parity (subjects, semesters, settings)', () => {
  const bundles = NAMESPACES.map((ns) => ({
    ns,
    zh: readLocale('zh-CN', ns),
    en: readLocale('en-US', ns),
  }))

  it('has flat non-empty string values with exact key parity per namespace', () => {
    for (const { ns, zh, en } of bundles) {
      expect(Object.keys(zh).length, `${ns} key count`).toBeGreaterThan(20)
      expect(Object.keys(zh).sort(), `${ns} keys`).toEqual(Object.keys(en).sort())
      for (const key of [...Object.keys(zh), ...Object.keys(en)]) {
        expect(typeof zh[key], `zh ${ns}:${key}`).toBe('string')
        expect(typeof en[key], `en ${ns}:${key}`).toBe('string')
        expect((zh[key] as string).trim().length, `zh nonempty ${ns}:${key}`).toBeGreaterThan(0)
        expect((en[key] as string).trim().length, `en nonempty ${ns}:${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('parses every message as ICU and matches argument types, tags and plural/select options', () => {
    for (const { ns, zh, en } of bundles) {
      for (const key of Object.keys(zh)) {
        const zhSig = signatureFor(zh[key] as string, 'zh-CN')
        const enSig = signatureFor(en[key] as string, 'en-US')
        expect(
          { args: enSig.args, tags: enSig.tags, options: enSig.options },
          `signature ${ns}:${key}`,
        ).toEqual({ args: zhSig.args, tags: zhSig.tags, options: zhSig.options })
      }
    }
  })

  it('has natural English without Chinese or key-equals-value placeholders', () => {
    const allowSelfValue = new Set(['ID', 'OK', 'Excel', 'Logo', 'GitHub', 'Gitee', 'Bing', 'cpolar'])
    for (const { ns, en } of bundles) {
      for (const [key, value] of Object.entries(en)) {
        expect(value, `en Chinese ${ns}:${key}`).not.toMatch(/[\u4e00-\u9fff]/)
        if (typeof value === 'string' && value === key && value.length > 2) {
          expect(allowSelfValue.has(value), `self placeholder ${ns}:${key}`).toBe(true)
        }
      }
    }
  })

  it('forbids $t() nesting and i18next plural suffix keys, and smoke-formats all ICU templates', () => {
    const suffixRe = /_(?:zero|one|two|few|many|other)$/
    for (const { ns, zh, en } of bundles) {
      for (const [key, value] of Object.entries(zh)) {
        expect(key, `plural suffix key ${ns}:${key}`).not.toMatch(suffixRe)
        expect(value as string, `$t in zh ${ns}:${key}`).not.toContain('$t(')
      }
      for (const [key, value] of Object.entries(en)) {
        expect(key, `plural suffix key en ${ns}:${key}`).not.toMatch(suffixRe)
        expect(value as string, `$t in en ${ns}:${key}`).not.toContain('$t(')
      }
      for (const [locale, dict] of [['zh-CN', zh], ['en-US', en]] as const) {
        for (const [key, text] of Object.entries(dict)) {
          const formatted = new IntlMessageFormat(text as string, locale, undefined, { ignoreTag: true }).format({
            name: 'Sample',
            className: 'Class A',
            subjectName: 'Math',
            course: 'Math',
            subject: 'Math',
            count: 2,
            total: 6,
            sizeMb: '2',
          }) as string
          expect(formatted.trim().length, `formatted ${ns}:${key}`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('has no dead locale keys and every direct or dynamic t() key exists in both locales', () => {
    function listSourceFiles(dir: string): string[] {
      return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) return listSourceFiles(full)
        if (!/\.(ts|tsx)$/.test(entry.name) || /\.test\.(ts|tsx)$/.test(entry.name)) return []
        return [full]
      })
    }

    for (const ns of NAMESPACES) {
      const dir = path.resolve(process.cwd(), 'apps', 'web', 'src', 'features', ns)
      const used = new Set<string>()
      for (const file of listSourceFiles(dir)) {
        const text = fs.readFileSync(file, 'utf8')
        for (const m of text.matchAll(/\bt\(\s*['"`]([^'"`]+)['"`]/g)) {
          if (!m[1].includes(':')) used.add(m[1])
        }
      }

      if (ns === 'subjects') {
        // Dynamic t(key) in examTypeDisplayLabel: values of EXAM_TYPE_LABEL_KEYS.
        const constantsText = fs.readFileSync(path.join(dir, 'constants.ts'), 'utf8')
        for (const m of constantsText.matchAll(/['"](examType[A-Za-z]+)['"]/g)) {
          used.add(m[1])
        }
        // Dynamic t(check.reason) from validateClassSubjectForm reason union literals.
        const validationText = fs.readFileSync(path.join(dir, 'validation.ts'), 'utf8')
        const unionLine = validationText.match(/export type ClassSubjectValidationReason =[^\n]+/)?.[0] ?? ''
        for (const m of unionLine.matchAll(/['"]([a-zA-Z]+)['"]/g)) {
          used.add(m[1])
        }
      }

      const { zh, en } = bundles.find((b) => b.ns === ns)!
      const zhKeys = Object.keys(zh)
      const enKeys = Object.keys(en)
      for (const key of used) {
        expect(zhKeys, `${ns} used key missing in zh: ${key}`).toContain(key)
        expect(enKeys, `${ns} used key missing in en: ${key}`).toContain(key)
      }
      const deadKeys = zhKeys.filter((key) => !used.has(key))
      expect(deadKeys, `${ns} unused dead keys`).toEqual([])
    }
  })
})
