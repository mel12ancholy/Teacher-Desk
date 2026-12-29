import { createElement, useEffect, type ReactNode } from 'react'
import i18n from 'i18next'
import ICU from 'i18next-icu'
import { I18nextProvider, initReactI18next } from 'react-i18next'

export { i18n }
export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const
export type AppLocale = 'zh-CN' | 'en-US' | 'en-XA'

export const LOCALE_STORAGE_KEY = 'app_locale'
const SUPPORTED_LANGUAGE_CODES: AppLocale[] = ['zh-CN', 'en-US', 'en-XA']

const localeModules = import.meta.glob('./locales/*/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>

function isPseudoLocaleEnabled(): boolean {
  const env = (import.meta as unknown as { env?: Record<string, unknown> }).env
  if (!env) return false
  return (
    Boolean(env.DEV) ||
    env.MODE === 'test' ||
    env.VITE_ENABLE_PSEUDO_LOCALE === 'true' ||
    env.VITE_ENABLE_PSEUDO_LOCALE === true
  )
}

export function buildIcuResources(): Record<string, Record<string, Record<string, string>>> {
  const resources: Record<string, Record<string, Record<string, string>>> = {}
  const includePseudo = isPseudoLocaleEnabled()
  for (const [path, rawModule] of Object.entries(localeModules)) {
    const match = /^\.\/locales\/([^/]+)\/([^/]+)\.json$/.exec(path)
    if (!match) continue
    const lng = match[1]
    const ns = match[2]
    if (lng === 'en-XA' && !includePseudo) continue
    if (typeof rawModule !== 'object' || rawModule === null) continue
    if (!resources[lng]) {
      resources[lng] = {}
    }
    resources[lng][ns] = { ...(rawModule as Record<string, string>) }
  }
  return resources
}

function readLocationSearch(): string {
  try {
    return typeof globalThis.location?.search === 'string' ? globalThis.location.search : ''
  } catch {
    return ''
  }
}

function readStoredLocale(): string | null {
  try {
    return typeof globalThis.localStorage !== 'undefined'
      ? globalThis.localStorage.getItem(LOCALE_STORAGE_KEY)
      : null
  } catch {
    return null
  }
}

function readBrowserLocale(): string {
  try {
    return typeof globalThis.navigator?.language === 'string' ? globalThis.navigator.language : ''
  } catch {
    return ''
  }
}

function writeStoredLocale(locale: AppLocale): void {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
    }
  } catch {
    // Ignore storage quota / privacy mode errors; in-memory language still changes.
  }
}

function normalizeExplicitLocale(value?: string | null): AppLocale | null {
  if (!value) return null
  switch (value.trim().toLowerCase()) {
    case 'zh':
    case 'zh-cn':
      return 'zh-CN'
    case 'en':
    case 'en-us':
      return 'en-US'
    case 'en-xa':
      return 'en-XA'
    default:
      return null
  }
}

function normalizeSecondaryLocale(value?: string | null): AppLocale | null {
  const exact = normalizeExplicitLocale(value)
  if (exact) return exact
  const normalized = (value ?? '').trim().toLowerCase()
  if (normalized.startsWith('zh')) return 'zh-CN'
  if (normalized.startsWith('en')) return 'en-US'
  return null
}

function getUrlLocale(search: string): AppLocale | null {
  return normalizeExplicitLocale(new URLSearchParams(search).get('lang'))
}

function persistUrlLocaleIfPresent(): void {
  const urlLocale = getUrlLocale(readLocationSearch())
  if (urlLocale) {
    writeStoredLocale(urlLocale)
  }
}

function htmlLangFor(locale: string): string {
  if (locale === 'en-US') return 'en'
  if (locale === 'en-XA') return 'en-XA'
  return 'zh-CN'
}

function syncDocumentLang(locale: string): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = htmlLangFor(locale)
  }
}

export function detectInitialLocale(
  search: string = readLocationSearch(),
  stored: string | null = readStoredLocale(),
  browser: string = readBrowserLocale(),
): AppLocale {
  const fromUrl = getUrlLocale(search)
  if (fromUrl) return fromUrl

  const fromStorage = normalizeSecondaryLocale(stored)
  if (fromStorage) return fromStorage

  const fromBrowser = normalizeSecondaryLocale(browser)
  if (fromBrowser) return fromBrowser

  return 'zh-CN'
}

/**
 * Initializes the shared i18next singleton synchronously (inline resources need no network backend)
 * and returns the live `i18n` instance immediately. Calling again is idempotent; when `locale` is
 * given, switches language immediately via `changeLanguage` (synchronous for bundled resources).
 */
export function ensureI18nInitialized(locale?: string): typeof i18n {
  const target = locale
    ? normalizeExplicitLocale(locale) ?? locale
    : undefined

  if (!i18n.isInitialized) {
    const icu = new ICU({
      parseErrorHandler: (err, key, res) => {
        if (import.meta.env.DEV) {
          console.error(`[i18n] ICU parse/format error for key "${key}": ${err.message}`)
        }
        return res
      },
    })
    void i18n
      .use(icu)
      .use(initReactI18next)
      .init({
        resources: buildIcuResources(),
        lng: target ?? detectInitialLocale(),
        fallbackLng: { 'en-XA': ['en-US'], default: ['zh-CN'] },
        supportedLngs: SUPPORTED_LANGUAGE_CODES,
        defaultNS: 'common',
        keySeparator: false,
        nsSeparator: ':',
        interpolation: { escapeValue: false },
        react: { useSuspense: false },
        returnEmptyString: false,
      })
    if (!target) {
      persistUrlLocaleIfPresent()
    }
  } else if (target && i18n.language !== target) {
    void i18n.changeLanguage(target)
  }

  syncDocumentLang(target ?? i18n.language ?? 'zh-CN')
  return i18n
}

export async function initI18n(initialLocale?: string): Promise<typeof i18n> {
  const target = initialLocale
    ? normalizeExplicitLocale(initialLocale) ?? initialLocale
    : detectInitialLocale()

  ensureI18nInitialized(target)
  if (!initialLocale) {
    persistUrlLocaleIfPresent()
  }
  if (i18n.language !== target) {
    await i18n.changeLanguage(target)
  }
  syncDocumentLang(target)
  return i18n
}

export async function changeAppLocale(locale: AppLocale): Promise<void> {
  ensureI18nInitialized()
  await i18n.changeLanguage(locale)
  writeStoredLocale(locale)
  syncDocumentLang(locale)
}

export interface I18nProviderProps {
  children?: ReactNode
  locale?: string
}

/**
 * Convenience provider wrapping I18nextProvider with the shared singleton.
 * Initial render guarantees synchronous initialization; `locale` prop changes apply in an effect.
 */
export function I18nProvider({ children, locale }: I18nProviderProps) {
  ensureI18nInitialized()

  useEffect(() => {
    if (!locale) return
    const target = normalizeExplicitLocale(locale) ?? locale
    if (i18n.language !== target) {
      void i18n.changeLanguage(target)
    }
  }, [locale])

  return createElement(I18nextProvider, { i18n }, children)
}
