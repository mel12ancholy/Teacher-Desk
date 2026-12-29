export function readErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const response = (error as { response?: { data?: { detail?: unknown } | null } }).response
  const detail = response?.data && typeof response.data === 'object' ? response.data.detail : undefined
  if (typeof detail === 'string' && detail.trim().length > 0) return detail
  return null
}

/**
 * Copies text to clipboard via async Clipboard API when available, falling back to
 * a hidden textarea + document.execCommand('copy') (useful in jsdom or older browsers).
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
    if (clipboard && typeof clipboard.writeText === 'function') {
      await clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to execCommand fallback.
  }

  try {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    try {
      textarea.focus()
      textarea.select()
      return Boolean(document.execCommand('copy'))
    } finally {
      document.body.removeChild(textarea)
    }
  } catch {
    return false
  }
}
