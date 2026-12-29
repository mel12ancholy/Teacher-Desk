import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { IntlMessageFormat } from 'intl-messageformat'
import { TYPE, parse, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'

const ROOT = process.cwd()
const ZH_PATH = path.join(ROOT, 'packages/i18n/src/locales/zh-CN/parent.json')
const EN_PATH = path.join(ROOT, 'packages/i18n/src/locales/en-US/parent.json')

function readLocale(filePath: string): Record<string, string> {
  const raw = fs.readFileSync(filePath, 'utf8')
  return JSON.parse(raw) as Record<string, string>
}

interface IcuSignature {
  args: string[]
  plurals: Record<string, string[]>
  selects: Record<string, string[]>
  tags: string[]
}

function extractSignature(elements: MessageFormatElement[]): IcuSignature {
  const args = new Set<string>()
  const plurals: Record<string, string[]> = {}
  const selects: Record<string, string[]> = {}
  const tags = new Set<string>()

  const visit = (nodes: MessageFormatElement[]) => {
    for (const node of nodes) {
      if (
        node.type === TYPE.argument ||
        node.type === TYPE.number ||
        node.type === TYPE.date ||
        node.type === TYPE.time
      ) {
        args.add(node.value)
      } else if (node.type === TYPE.plural) {
        args.add(node.value)
        plurals[node.value] = Object.keys(node.options).sort()
        for (const opt of Object.values(node.options)) visit(opt.value)
      } else if (node.type === TYPE.select) {
        args.add(node.value)
        selects[node.value] = Object.keys(node.options).sort()
        for (const opt of Object.values(node.options)) visit(opt.value)
      } else if (node.type === TYPE.tag) {
        tags.add(node.value)
        visit(node.children)
      }
    }
  }
  visit(elements)

  return {
    args: [...args].sort(),
    plurals: Object.fromEntries(Object.entries(plurals).sort(([a], [b]) => a.localeCompare(b))),
    selects: Object.fromEntries(Object.entries(selects).sort(([a], [b]) => a.localeCompare(b))),
    tags: [...tags].sort(),
  }
}

function buildSampleValues(sig: IcuSignature): Record<string, string | number> {
  const values: Record<string, string | number> = {}
  for (const name of sig.args) {
    if (sig.plurals[name]) {
      values[name] = 2
    } else {
      values[name] = 'Sample'
    }
  }
  return values
}

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) collectSourceFiles(full, out)
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

describe('parent i18n locale files parity and ICU validity', () => {
  it('zh-CN and en-US parent.json have identical non-empty flat keys', () => {
    const zh = readLocale(ZH_PATH)
    const en = readLocale(EN_PATH)
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(zh).length).toBeGreaterThan(30)

    for (const [key, value] of Object.entries(zh)) {
      expect(typeof value).toBe('string')
      expect(value.trim().length).toBeGreaterThan(0)
      expect(key).not.toMatch(/_one$|_other$/)
      expect(value).not.toContain('$t(')
    }
    for (const [key, value] of Object.entries(en)) {
      expect(typeof value).toBe('string')
      expect(value.trim().length).toBeGreaterThan(0)
      expect(key).not.toMatch(/_one$|_other$/)
      expect(value).not.toContain('$t(')
      expect(value).not.toMatch(/[\u4e00-\u9fff]/)
      expect(value === key && value.length > 2).toBe(false)
    }
  })

  it('every value parses as valid ICU and zh/en share identical arg, plural/select and tag signatures', () => {
    const zh = readLocale(ZH_PATH)
    const en = readLocale(EN_PATH)

    for (const key of Object.keys(zh)) {
      const zhAst = parse(zh[key])
      const enAst = parse(en[key])
      const zhSig = extractSignature(zhAst)
      const enSig = extractSignature(enAst)
      expect(enSig, `ICU signature mismatch for key "${key}"`).toEqual(zhSig)

      expect(() => new IntlMessageFormat(zh[key], 'zh-CN').format(buildSampleValues(zhSig))).not.toThrow()
      expect(() => new IntlMessageFormat(en[key], 'en-US').format(buildSampleValues(enSig))).not.toThrow()
    }
  })

  it('every literal parent-namespace t() key used in apps/parent source exists in parent.json', () => {
    const zh = readLocale(ZH_PATH)
    const srcDir = path.join(ROOT, 'apps/parent/src/features')
    const files = collectSourceFiles(srcDir)
    const missing: string[] = []

    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8')
      const pattern = /\bt\(\s*'([^']+)'/g
      let match: RegExpExecArray | null
      while ((match = pattern.exec(text)) !== null) {
        const rawKey = match[1]
        if (rawKey.includes(':')) continue
        if (!(rawKey in zh)) {
          missing.push(`${path.basename(file)}: ${rawKey}`)
        }
      }
    }
    expect(missing).toEqual([])
  })
})
