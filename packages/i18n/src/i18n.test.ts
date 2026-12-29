import { execFileSync } from 'node:child_process'
import { createElement, type ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import IntlMessageFormat from 'intl-messageformat'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  I18nProvider,
  SUPPORTED_LOCALES,
  buildIcuResources,
  changeAppLocale,
  detectInitialLocale,
  ensureI18nInitialized,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  i18n,
  initI18n,
  useFormatters,
  type AppLocale,
} from './index'

const localeFiles = import.meta.glob('./locales/*/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>

function groupLocaleFiles(): Record<string, Record<string, Record<string, string>>> {
  const grouped: Record<string, Record<string, Record<string, string>>> = {}
  for (const [path, content] of Object.entries(localeFiles)) {
    const parts = path.split('/')
    const lng = parts[parts.length - 2]
    const ns = parts[parts.length - 1].replace(/\.json$/, '')
    grouped[lng] = grouped[lng] ?? {}
    grouped[lng][ns] = content
  }
  return grouped
}

type AstElement = {
  type: number
  value?: string
  options?: Record<string, { value?: AstElement[] }>
  children?: AstElement[]
}

// @formatjs/icu-messageformat-parser TYPE enum:
// 0 literal, 1 argument, 2 number, 3 date, 4 time, 5 select, 6 plural, 7 pound (#), 8 tag.
const ELEMENT_TYPE_NAMES: Record<number, string> = {
  1: 'argument',
  2: 'number',
  3: 'date',
  4: 'time',
  5: 'select',
  6: 'plural',
  8: 'tag',
}

const LITERAL_TAG_TOKEN = /<\/?([A-Za-z][A-Za-z0-9_-]*|[0-9]+)>/g

function collectVariables(
  elements: AstElement[],
  names: Set<string>,
  typePairs: Set<string>,
): void {
  for (const el of elements) {
    // With ignoreTag: true (matching i18next-icu runtime), tags appear inside literal text
    // rather than tag AST nodes; type 7 is plural pound '#', never a variable.
    if (el.type === 0 && typeof el.value === 'string') {
      for (const match of el.value.matchAll(LITERAL_TAG_TOKEN)) {
        names.add(`tag:${match[1]}`)
        typePairs.add(`tag:${match[1]}:tag`)
      }
    }
    if (el.type === 8 && typeof el.value === 'string') {
      names.add(`tag:${el.value}`)
      typePairs.add(`tag:${el.value}:tag`)
    }
    if (el.type >= 1 && el.type <= 6 && typeof el.value === 'string') {
      names.add(el.value)
      typePairs.add(`${el.value}:${ELEMENT_TYPE_NAMES[el.type]}`)
    }
    if (el.options) {
      for (const option of Object.values(el.options)) {
        collectVariables(option.value ?? [], names, typePairs)
      }
    }
    if (el.children) {
      collectVariables(el.children, names, typePairs)
    }
  }
}

function icuSignature(message: string, locale: string): string {
  const mf = new IntlMessageFormat(message, locale, undefined, { ignoreTag: true })
  const ast = mf.getAst() as unknown as AstElement[]
  const names = new Set<string>()
  const typePairs = new Set<string>()
  collectVariables(ast, names, typePairs)
  return JSON.stringify({
    variables: [...names].sort(),
    types: [...typePairs].sort(),
  })
}

function collectDummyValues(
  elements: AstElement[],
  sampleText: string,
  countValue: number,
  values: Record<string, unknown>,
): boolean {
  let hasVariables = false
  for (const el of elements) {
    if (el.type >= 1 && el.type <= 6 && typeof el.value === 'string') {
      hasVariables = true
      if (el.type === 1 && values[el.value] === undefined) {
        values[el.value] = sampleText
      } else if (el.type === 2) {
        values[el.value] = 12
      } else if ((el.type === 3 || el.type === 4) && values[el.value] === undefined) {
        values[el.value] = new Date(Date.UTC(2026, 5, 30, 12, 34, 0))
      } else if (el.type === 5 && values[el.value] === undefined) {
        values[el.value] = Object.keys(el.options ?? {})[0] ?? 'other'
      } else if (el.type === 6) {
        values[el.value] = countValue
      }
    }
    if (el.options) {
      for (const option of Object.values(el.options)) {
        if (collectDummyValues(option.value ?? [], sampleText, countValue, values)) {
          hasVariables = true
        }
      }
    }
    if (el.children && collectDummyValues(el.children, sampleText, countValue, values)) {
      hasVariables = true
    }
  }
  return hasVariables
}

function isNestingReference(text: string): boolean {
  return text.includes('$t(')
}

function isPluralSuffixKey(key: string): boolean {
  return /_(?:zero|one|two|few|many|other)$/.test(key)
}

const REQUIRED_COMMON_KEYS = [
  'appName', 'save', 'cancel', 'confirm', 'delete', 'edit', 'create', 'add', 'search',
  'reset', 'export', 'import', 'importExcel', 'exportExcel', 'actions', 'status', 'type',
  'name', 'date', 'all', 'none', 'yes', 'no', 'close', 'loading', 'empty', 'pleaseSelect',
  'pleaseInput', 'operationSuccess', 'operationFailed', 'deleteSuccess', 'saveSuccess',
  'deleteConfirm', 'required', 'back', 'refresh', 'view', 'detail', 'submit', 'total',
  'items', 'page', 'prev', 'next', 'language', 'zhCN', 'enUS', 'logout', 'profile',
  'changePassword',
]

afterEach(async () => {
  vi.restoreAllMocks()
  window.history.replaceState({}, '', '/')
  await act(async () => {
    if (i18n.isInitialized && i18n.language !== 'zh-CN') {
      await i18n.changeLanguage('zh-CN')
    }
  })
  localStorage.clear()
})

describe('i18n initialization and ICU resources', () => {
  it('exports SUPPORTED_LOCALES and aggregates locale JSONs via buildIcuResources', () => {
    expect(SUPPORTED_LOCALES).toEqual(['zh-CN', 'en-US'])
    const resources = buildIcuResources()
    expect(resources['zh-CN']?.common?.save).toBe('保存')
    expect(resources['en-US']?.common?.save).toBe('Save')
    expect(typeof resources['zh-CN']?.layout).toBe('object')
    expect(typeof resources['en-US']?.layout).toBe('object')
  })

  it('initializes synchronously with inline resources so t() works immediately and initI18n returns i18n', async () => {
    const instance = ensureI18nInitialized('zh-CN')
    expect(instance).toBe(i18n)
    expect(i18n.isInitialized).toBe(true)
    expect(i18n.t('common:save')).toBe('保存')

    const resolved = await initI18n('en-US')
    expect(resolved).toBe(i18n)
    expect(i18n.language).toBe('en-US')
    expect(i18n.t('common:save')).toBe('Save')
    expect(i18n.t('save')).toBe('Save')

    expect(i18n.options.keySeparator).toBe(false)
    expect(i18n.options.nsSeparator).toBe(':')
    expect(i18n.options.fallbackLng).toEqual({ 'en-XA': ['en-US'], default: ['zh-CN'] })
    expect(i18n.options.supportedLngs).toEqual(
      expect.arrayContaining(['zh-CN', 'en-US', 'en-XA']),
    )
    expect(i18n.options.interpolation?.escapeValue).toBe(false)
  })

  it('formats ICU variables, plural and apostrophes in both zh-CN and en-US', async () => {
    await changeAppLocale('en-US')
    expect(i18n.t('common:assignedItems', { name: 'Ada', count: 1 })).toBe('Ada has 1 item')
    expect(i18n.t('common:assignedItems', { name: 'Ada', count: 3 })).toBe('Ada has 3 items')
    expect(i18n.t('common:noPermission')).toBe(
      "You don't have permission to view this page",
    )

    await changeAppLocale('zh-CN')
    expect(i18n.t('common:assignedItems', { name: '小明', count: 1 })).toBe('小明有 1 项')
    expect(i18n.t('common:assignedItems', { name: '小明', count: 5 })).toBe('小明有 5 项')
    expect(i18n.t('common:noPermission')).toBe('暂无权限查看此页面')
  })

  it('keeps flat keys containing dots accessible with keySeparator false', async () => {
    await initI18n('en-US')
    expect(i18n.t('common:appName')).toBe('Teacher Desk')
    expect(typeof i18n.t('layout:settings')).toBe('string')
  })

  it('supports switching to en-XA without throwing, using pseudo strings, falling back to en-US for missing namespaces and formatting with en-XA tag', async () => {
    await changeAppLocale('en-XA')
    expect(i18n.language).toBe('en-XA')
    expect(document.documentElement.lang).toBe('en-XA')
    expect(localStorage.getItem('app_locale')).toBe('en-XA')

    // Generated en-XA bundles provide pseudo strings; fallbackLng routes missing keys/namespaces to en-US (never zh-CN).
    const pseudoResources = buildIcuResources()['en-XA']
    expect(pseudoResources?.common?.save).toBeTruthy()
    expect(i18n.t('common:save')).toBe(pseudoResources.common.save)
    expect(i18n.t('common:save')).not.toBe('保存')
    expect(i18n.t('common:assignedItems', { name: 'Ada', count: 2 })).toContain('Ada')
    expect(i18n.t('common:assignedItems', { name: 'Ada', count: 2 })).toContain('2')

    const fallbackNs = '__pseudoFallbackTest'
    try {
      i18n.addResourceBundle('en-US', fallbackNs, { onlyEnglish: 'English only fallback' }, true, true)
      expect(i18n.t(`${fallbackNs}:onlyEnglish`)).toBe('English only fallback')
    } finally {
      i18n.removeResourceBundle('en-US', fallbackNs)
    }

    const wrapper = ({ children }: { children?: ReactNode }) =>
      createElement(I18nProvider, null, children)
    const { result } = renderHook(() => useFormatters(), { wrapper })
    expect(result.current.locale).toBe('en-XA')
    expect(result.current.formatPercent(0.85)).toContain('85')
    expect(result.current.formatNumber(1234.5)).toBe('1,234.5')
  })

  it('reports ICU parse/format errors via parseErrorHandler in DEV and returns raw fallback without throwing', async () => {
    ensureI18nInitialized('zh-CN')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const key = '__reviewTestBrokenIcu'
    try {
      i18n.addResourceBundle('zh-CN', '__reviewTest', { [key]: '{unclosed' }, true, true)
      let output = ''
      expect(() => {
        output = i18n.t(`__reviewTest:${key}`)
      }).not.toThrow()
      expect(output).toBe('{unclosed')
      if (import.meta.env.DEV) {
        expect(errorSpy).toHaveBeenCalled()
      }
    } finally {
      i18n.removeResourceBundle('zh-CN', '__reviewTest')
      errorSpy.mockRestore()
    }
  })

  it('supports Date objects and epoch ms for ICU date and raw numbers for number at runtime', async () => {
    await initI18n('en-US')
    const key = '__reviewTestDateNum'
    try {
      i18n.addResourceBundle(
        'en-US',
        '__reviewTest',
        { [key]: '{d, date, short} {n, number} {p, select, a {A} other {B}}' },
        true,
        true,
      )
      const withDateObj = i18n.t(`__reviewTest:${key}`, {
        d: new Date(Date.UTC(2026, 5, 30, 12, 0, 0)),
        n: 1234,
        p: 'a',
      })
      expect(withDateObj).not.toContain('{')
      expect(withDateObj).toContain('1,234')
      expect(withDateObj).toContain('A')

      const withEpochMs = i18n.t(`__reviewTest:${key}`, {
        d: Date.UTC(2026, 5, 30, 12, 0, 0),
        n: 12,
        p: 'b',
      })
      expect(withEpochMs).not.toContain('{')
      expect(withEpochMs).toContain('12')
      expect(withEpochMs).toContain('B')
    } finally {
      i18n.removeResourceBundle('en-US', '__reviewTest')
    }
  })
})

describe('locale JSON quality and parity', () => {
  it('contains all required common keys in both zh-CN and en-US', () => {
    const grouped = groupLocaleFiles()
    for (const key of REQUIRED_COMMON_KEYS) {
      expect(grouped['zh-CN']?.common?.[key], `zh-CN common.${key}`).toBeTruthy()
      expect(grouped['en-US']?.common?.[key], `en-US common.${key}`).toBeTruthy()
    }
  })

  it('includes tag names in parity signatures so tag mismatches fail and type 7 pound is not a variable', () => {
    expect(icuSignature('<b>Hello {name}</b>', 'en-US')).toBe(icuSignature('<b>Hi {name}</b>', 'zh-CN'))
    expect(icuSignature('<b>Hello</b>', 'en-US')).not.toBe(icuSignature('<i>Hello</i>', 'en-US'))
    expect(icuSignature('<0>Hello</0>', 'en-US')).not.toBe(icuSignature('<1>Hello</1>', 'en-US'))
    expect(icuSignature('<0>Hello</0>', 'en-US')).toBe(icuSignature('<0>你好</0>', 'zh-CN'))
    // Pound '#' inside plural (AST type 7) must not be collected as a variable or tag.
    const pluralA = icuSignature('{count, plural, one {# item} other {# items}}', 'en-US')
    const pluralB = icuSignature('{count, plural, other {共 # 条}}', 'zh-CN')
    expect(pluralA).toBe(pluralB)
  })

  it('parses every locale message as ICU and matches zh-CN / en-US keys, variables, tags and ICU types', () => {
    const grouped = groupLocaleFiles()
    expect(Object.keys(grouped['zh-CN'] ?? {})).toEqual(expect.arrayContaining(['common', 'layout']))
    expect(Object.keys(grouped['zh-CN'] ?? {}).sort()).toEqual(Object.keys(grouped['en-US'] ?? {}).sort())

    for (const [ns, zhMessages] of Object.entries(grouped['zh-CN'])) {
      const enMessages = grouped['en-US'][ns]
      expect(enMessages, `en-US namespace ${ns}`).toBeDefined()
      expect(Object.keys(zhMessages).sort()).toEqual(Object.keys(enMessages).sort())

      for (const [key, zhText] of Object.entries(zhMessages)) {
        const enText = enMessages[key]
        expect(typeof zhText).toBe('string')
        expect(typeof enText).toBe('string')
        expect(zhText.length).toBeGreaterThan(0)
        expect(enText.trim().length).toBeGreaterThan(0)
        expect(enText).not.toMatch(/[\u4e00-\u9fff]/)

        expect(() => new IntlMessageFormat(zhText, 'zh-CN', undefined, { ignoreTag: true })).not.toThrow()
        expect(() => new IntlMessageFormat(enText, 'en-US', undefined, { ignoreTag: true })).not.toThrow()
        expect(icuSignature(zhText, 'zh-CN'), `${ns}:${key}`).toBe(icuSignature(enText, 'en-US'))
      }
    }

    expect(grouped['en-XA'], 'en-XA pseudolocale namespaces must be generated').toBeDefined()
    expect(Object.keys(grouped['en-XA']).sort()).toEqual(Object.keys(grouped['en-US'] ?? {}).sort())
    for (const [ns, pseudoMessages] of Object.entries(grouped['en-XA'])) {
      const enMessages = grouped['en-US']?.[ns] ?? {}
      expect(Object.keys(pseudoMessages).sort(), `en-XA namespace ${ns} keys`).toEqual(
        Object.keys(enMessages).sort(),
      )
      for (const [key, text] of Object.entries(pseudoMessages)) {
        expect(() => new IntlMessageFormat(text, 'en-US', undefined, { ignoreTag: true })).not.toThrow()
        expect(icuSignature(text, 'en-US')).toBe(icuSignature(enMessages[key], 'en-US'))
      }
    }
  })

  it('rejects $t() nesting references and i18next plural suffix keys in locale JSONs', () => {
    expect(isNestingReference('$t(common:save)')).toBe(true)
    expect(isPluralSuffixKey('itemCount_one')).toBe(true)
    expect(isPluralSuffixKey('itemCount_other')).toBe(true)
    expect(isPluralSuffixKey('itemCount')).toBe(false)

    for (const [path, messages] of Object.entries(localeFiles)) {
      for (const [key, text] of Object.entries(messages)) {
        expect(isNestingReference(text), `${path} ${key} must not contain $t(`).toBe(false)
        expect(isPluralSuffixKey(key), `${path} ${key} must use ICU plural in one key`).toBe(false)
      }
    }
  })

  it('smoke-formats every zh-CN and en-US message with AST-derived dummy values (counts 1 and 2)', () => {
    const grouped = groupLocaleFiles()
    for (const lng of ['zh-CN', 'en-US'] as const) {
      const sampleText = lng === 'zh-CN' ? '测试' : 'sample'
      for (const [ns, messages] of Object.entries(grouped[lng] ?? {})) {
        for (const [key, template] of Object.entries(messages)) {
          for (const count of [1, 2]) {
            const values: Record<string, unknown> = {}
            const mf = new IntlMessageFormat(template, lng, undefined, { ignoreTag: true })
            const hasVariables = collectDummyValues(
              mf.getAst() as unknown as AstElement[],
              sampleText,
              count,
              values,
            )
            let formatted = ''
            expect(() => {
              formatted = String(mf.format(values))
            }, `${lng} ${ns}:${key} (count=${count})`).not.toThrow()
            expect(formatted.length, `${lng} ${ns}:${key} empty output`).toBeGreaterThan(0)
            if (hasVariables) {
              expect(formatted, `${lng} ${ns}:${key} unsubstituted template`).not.toBe(template)
            }
          }
        }
      }
    }
  })
})

describe('detectInitialLocale and changeAppLocale', () => {
  it('prioritizes URL ?lang= over stored locale and normalizes supported aliases', () => {
    expect(detectInitialLocale('?lang=en-US', 'zh-CN', 'zh-CN')).toBe('en-US')
    expect(detectInitialLocale('?lang=zh-CN', 'en-US', 'en-US')).toBe('zh-CN')
    expect(detectInitialLocale('?lang=zh', 'en-US', 'en-US')).toBe('zh-CN')
    expect(detectInitialLocale('?lang=en', 'zh-CN', 'zh-CN')).toBe('en-US')
    expect(detectInitialLocale('?lang=en-XA', 'zh-CN', 'zh-CN')).toBe('en-XA')
    expect(detectInitialLocale('?lang=EN-xa', 'zh-CN', 'zh-CN')).toBe('en-XA')
    expect(detectInitialLocale('lang=en-US&x=1', 'zh-CN', 'zh-CN')).toBe('en-US')
  })

  it('falls through invalid URL values to stored, then browser, then zh-CN', () => {
    expect(detectInitialLocale('?lang=fr', 'en-US', 'zh-CN')).toBe('en-US')
    expect(detectInitialLocale('', 'en-US', 'zh-CN')).toBe('en-US')
    expect(detectInitialLocale('', 'en-XA', 'zh-CN')).toBe('en-XA')
    expect(detectInitialLocale('', null, 'zh-TW')).toBe('zh-CN')
    expect(detectInitialLocale('', null, 'zh-Hans-CN')).toBe('zh-CN')
    expect(detectInitialLocale('', null, 'en-GB')).toBe('en-US')
    expect(detectInitialLocale('', null, 'en')).toBe('en-US')
    expect(detectInitialLocale('', null, 'fr-FR')).toBe('zh-CN')
    expect(detectInitialLocale('?lang=bogus', 'also-bogus', 'de-DE')).toBe('zh-CN')
  })

  it('does not throw when localStorage access throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage disabled', 'SecurityError')
    })
    expect(detectInitialLocale('', undefined, 'en-GB')).toBe('en-US')
    expect(detectInitialLocale('', undefined, 'fr-FR')).toBe('zh-CN')
  })

  it('detects browser language by default when search/storage are absent', () => {
    localStorage.clear()
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB')
    expect(detectInitialLocale('')).toBe('en-US')
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN')
    expect(detectInitialLocale('')).toBe('zh-CN')
  })

  it('persists URL ?lang= to localStorage during initI18n() default detection', async () => {
    localStorage.setItem('app_locale', 'zh-CN')
    window.history.replaceState({}, '', '/?lang=en-US')
    await initI18n()
    expect(i18n.language).toBe('en-US')
    expect(localStorage.getItem('app_locale')).toBe('en-US')
    expect(document.documentElement.lang).toBe('en')
  })

  it('changeAppLocale persists app_locale and sets document.documentElement.lang per locale', async () => {
    const cases: Array<[AppLocale, string]> = [
      ['en-US', 'en'],
      ['zh-CN', 'zh-CN'],
      ['en-XA', 'en-XA'],
    ]
    for (const [locale, htmlLang] of cases) {
      await changeAppLocale(locale)
      expect(i18n.language).toBe(locale)
      expect(localStorage.getItem('app_locale')).toBe(locale)
      expect(document.documentElement.lang).toBe(htmlLang)
    }
  })
})

describe('Intl formatters', () => {
  it('formatDate keeps YYYY-MM-DD calendar date unchanged in UTC-10 and UTC+14 timezones', () => {
    const originalTz = process.env.TZ
    try {
      process.env.TZ = 'Pacific/Honolulu'
      expect(new Date(2026, 5, 30).getDate()).toBe(30)
      expect(formatDate('2026-06-30', 'en-US')).toBe('06/30/2026')
      expect(formatDate('2026-06-30', 'zh-CN')).toBe('2026/06/30')
      expect(formatDate('2026-06-30', 'en-US')).not.toContain('06/29')

      process.env.TZ = 'Pacific/Kiritimati'
      expect(formatDate('2026-06-30', 'en-US')).toBe('06/30/2026')
      expect(formatDate('2026-06-30', 'zh-CN')).toBe('2026/06/30')

      process.env.TZ = 'America/New_York'
      expect(formatDate('2026-01-01', 'en-US')).toBe('01/01/2026')
      process.env.TZ = 'Asia/Shanghai'
      expect(formatDate('2026-01-01', 'en-US')).toBe('01/01/2026')
    } finally {
      if (originalTz === undefined) delete process.env.TZ
      else process.env.TZ = originalTz
    }
  })

  it('proves local-calendar TZ semantics in a fresh child process with TZ=Pacific/Honolulu', () => {
    const script = [
      "const d = new Date(2026, 5, 30)",
      "const utcParsed = new Date('2026-06-30')",
      "const fmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' })",
      "process.stdout.write(JSON.stringify({ tz: process.env.TZ, localDay: d.getDate(), localOut: fmt.format(d), utcDay: utcParsed.getDate(), utcOut: fmt.format(utcParsed) }))",
    ].join('; ')
    const out = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, TZ: 'Pacific/Honolulu' },
      encoding: 'utf8',
    })
    const parsed = JSON.parse(out) as {
      tz: string
      localDay: number
      localOut: string
      utcDay: number
      utcOut: string
    }
    expect(parsed.tz).toBe('Pacific/Honolulu')
    expect(parsed.localDay).toBe(30)
    expect(parsed.localOut).toBe('06/30/2026')
    // Naive UTC parsing shifts June 30 back to June 29 in UTC-10, proving local construction matters.
    expect(parsed.utcDay).toBe(29)
    expect(parsed.utcOut).toBe('06/29/2026')
  })

  it('formatDate and formatDateTime handle nullish, empty and invalid values and calendar overflow', () => {
    const invalidInputs: Array<string | Date | null | undefined> = [
      null,
      undefined,
      '',
      '   ',
      'not-a-date',
      new Date(Number.NaN),
      '2026-02-30',
      '2023-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-01-00',
      '2026-04-31',
    ]
    for (const input of invalidInputs) {
      expect(formatDate(input, 'en-US'), `formatDate(${String(input)})`).toBe('')
      expect(formatDateTime(input, 'en-US'), `formatDateTime(${String(input)})`).toBe('')
    }
    expect(formatDate('2024-02-29', 'en-US')).toBe('02/29/2024')
    expect(formatDate('2026-12-31', 'en-US')).toBe('12/31/2026')
  })

  it('formatDate and formatDateTime handle Date objects and ISO timestamps with timezone option', () => {
    expect(formatDate(new Date(2026, 5, 30), 'en-US')).toBe('06/30/2026')
    expect(formatDateTime('2026-06-30T12:34:00Z', 'en-US', 'UTC')).toBe('06/30/2026, 12:34 PM')
    expect(formatDateTime(new Date('2026-06-30T12:34:00Z'), 'en-US', 'UTC')).toBe(
      '06/30/2026, 12:34 PM',
    )
    const expectedLocalTime = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date('2026-06-30T12:34:00Z'))
    expect(formatDateTime('2026-06-30T12:34:00Z', 'en-US')).toBe(expectedLocalTime)
    expect(formatDate('2026-06-30T12:34:00Z', 'en-US')).toContain('2026')
    expect(formatDate('')).toBe('')
    expect(formatDateTime('')).toBe('')
  })

  it('formatNumber and formatPercent follow ratio 0..1 semantics and fractionDigits', () => {
    expect(formatNumber(1234.5, 'en-US')).toBe('1,234.5')
    expect(formatNumber(1234.5, 'en-US', { maximumFractionDigits: 0 })).toBe('1,235')
    expect(formatPercent(0.85, 'en-US')).toBe('85%')
    expect(formatPercent(0.856, 'en-US', 1)).toBe('85.6%')
    expect(formatPercent(0.85, 'zh-CN')).toBe('85%')
    expect(formatPercent(1, 'en-US', 2)).toBe('100.00%')
  })

  it('useFormatters subscribes to language changes and formats with active locale', async () => {
    await changeAppLocale('zh-CN')
    const wrapper = ({ children }: { children?: ReactNode }) =>
      createElement(I18nProvider, { locale: 'zh-CN' }, children)
    const { result } = renderHook(() => useFormatters(), { wrapper })

    expect(result.current.locale).toBe('zh-CN')
    expect(result.current.formatDate('2026-06-30')).toBe('2026/06/30')
    expect(result.current.formatNumber(1234.5)).toBe('1,234.5')

    await act(async () => {
      await changeAppLocale('en-US')
    })
    expect(result.current.locale).toBe('en-US')
    expect(result.current.formatDate('2026-06-30')).toBe('06/30/2026')
    expect(result.current.formatPercent(0.85)).toBe('85%')
    expect(result.current.formatDateTime('2026-06-30T12:34:00Z', 'en-US', 'UTC')).toBe(
      '06/30/2026, 12:34 PM',
    )
    expect(result.current.formatDate('2026-06-30', 'zh-CN')).toBe('2026/06/30')
    expect(result.current.formatNumber(1234.5, 'en-US', { maximumFractionDigits: 0 })).toBe(
      '1,235',
    )
    expect(result.current.formatPercent(0.856, 'en-US', 1)).toBe('85.6%')
    expect(result.current.formatDateTime('2026-06-30T12:34:00Z', undefined, 'UTC')).toContain(
      '12:34',
    )
    expect(result.current.formatDate(null)).toBe('')
  })
})
