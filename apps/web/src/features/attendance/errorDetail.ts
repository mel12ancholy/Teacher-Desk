export function extractErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: { data?: unknown } }).response
  const data = response?.data
  if (!data || typeof data !== 'object') return null
  const detail = (data as { detail?: unknown }).detail
  if (typeof detail !== 'string') return null
  const trimmed = detail.trim()
  if (!trimmed || trimmed === 'Network Error' || trimmed === 'Network error') return null
  return detail
}

export function resolveInlineError(error: unknown, fallback: string): string {
  return extractErrorDetail(error) ?? fallback
}
