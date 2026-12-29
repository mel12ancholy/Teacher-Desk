import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from './i18n'

const PURE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

function resolveLocale(locale?: string): string {
  return locale ?? (i18n.language || i18n.resolvedLanguage || 'zh-CN')
}

function toDateValue(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  const match = PURE_DATE_PATTERN.exec(trimmed)
  if (match) {
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    const date = new Date(year, month - 1, day)
    if (year >= 0 && year < 100) {
      date.setFullYear(year)
    }
    if (
      Number.isNaN(date.getTime()) ||
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return null
    }
    return date
  }
  const parsed = new Date(trimmed)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/**
 * Formats a calendar date or timestamp. Pure `YYYY-MM-DD` strings are constructed with local
 * numeric components (`new Date(y, m - 1, d)`), never UTC-midnight parsing, and rejected on
 * calendar overflow (e.g. `2026-02-30`). Returns `''` for nullish, empty, or invalid dates.
 */
export function formatDate(
  value: string | Date | null | undefined,
  locale?: string,
): string {
  const date = toDateValue(value)
  if (!date) return ''
  return new Intl.DateTimeFormat(resolveLocale(locale), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function formatDateTime(
  value: string | Date | null | undefined,
  locale?: string,
  timeZone?: string,
): string {
  const date = toDateValue(value)
  if (!date) return ''
  return new Intl.DateTimeFormat(resolveLocale(locale), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(date)
}

export function formatNumber(
  value: number,
  locale?: string,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(resolveLocale(locale), options).format(value)
}

/**
 * Formats a ratio in `[0, 1]` (e.g. `0.85` -> `85%`) using Intl percent style.
 */
export function formatPercent(
  ratio: number,
  locale?: string,
  fractionDigits?: number,
): string {
  return new Intl.NumberFormat(resolveLocale(locale), {
    style: 'percent',
    ...(fractionDigits !== undefined
      ? { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }
      : {}),
  }).format(ratio)
}

export function useFormatters(): {
  locale: string
  formatDate: typeof formatDate
  formatDateTime: typeof formatDateTime
  formatNumber: typeof formatNumber
  formatPercent: typeof formatPercent
} {
  const { i18n: activeI18n } = useTranslation()
  const locale = activeI18n.language || activeI18n.resolvedLanguage || 'zh-CN'

  return useMemo(
    () => ({
      locale,
      formatDate: (value: string | Date | null | undefined, overrideLocale?: string) =>
        formatDate(value, overrideLocale ?? locale),
      formatDateTime: (
        value: string | Date | null | undefined,
        overrideLocale?: string,
        timeZone?: string,
      ) => formatDateTime(value, overrideLocale ?? locale, timeZone),
      formatNumber: (
        value: number,
        overrideLocale?: string,
        options?: Intl.NumberFormatOptions,
      ) => formatNumber(value, overrideLocale ?? locale, options),
      formatPercent: (
        ratio: number,
        overrideLocale?: string,
        fractionDigits?: number,
      ) => formatPercent(ratio, overrideLocale ?? locale, fractionDigits),
    }),
    [locale],
  )
}
