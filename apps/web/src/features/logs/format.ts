const LOG_TIME_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
}

/**
 * Formats an operation log timestamp with second precision in the given locale.
 * Returns an empty string for empty or invalid date input.
 */
export function formatLogTime(value: string, locale: string): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, LOG_TIME_FORMAT_OPTIONS).format(date)
}
