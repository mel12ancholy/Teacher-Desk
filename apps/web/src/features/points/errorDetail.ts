export function extractErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: unknown }).response
  if (!response || typeof response !== 'object') return null
  const data = (response as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null
  const detail = (data as { detail?: unknown }).detail
  if (typeof detail === 'string' && detail.trim() !== '') return detail
  return null
}

export function extractHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: unknown }).response
  if (!response || typeof response !== 'object') return null
  const status = (response as { status?: unknown }).status
  return typeof status === 'number' ? status : null
}

/**
 * Only surfaces backend string detail. Never returns error.message (avoids raw
 * transport strings such as "Network Error"); falls back to localized fallback.
 */
export function resolveErrorMessage(error: unknown, fallback: string): string {
  return extractErrorDetail(error) ?? fallback
}
