import type { AxiosRequestConfig } from 'axios'
import { createHttpClient, type HttpClient } from '@teacher-desk/shared'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'

export interface ParentApiError extends Error {
  /** User-facing error detail (backend `detail` string when present, otherwise localized fallback). */
  detail: string
  status?: number
  data?: unknown
}

interface ErrorShape {
  message?: string
  response?: {
    status?: number
    data?: unknown
  }
}

/**
 * Converts any rejected parent HTTP error into an `Error` whose `.message` and `.detail`
 * carry the backend `detail` (or localized network/request fallback), never a raw Axios
 * "Request failed with status code ..." or "Network Error" string. Never triggers toast.
 */
export function toParentApiError(error: unknown): ParentApiError {
  if (
    error instanceof Error &&
    error.name === 'ParentApiError' &&
    typeof (error as Partial<ParentApiError>).detail === 'string'
  ) {
    return error as ParentApiError
  }

  ensureI18nInitialized()
  const shape = (error ?? {}) as ErrorShape
  const response = shape.response
  const data = response?.data

  let detailFromBody: string | null = null
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const candidate = (data as { detail?: unknown }).detail
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      detailFromBody = candidate
    }
  } else if (typeof data === 'string' && data.trim() !== '') {
    detailFromBody = data
  }

  const message = response
    ? (detailFromBody ?? i18n.t('common:requestFailed'))
    : i18n.t('common:networkError')

  const wrapped = new Error(message) as ParentApiError
  wrapped.name = 'ParentApiError'
  wrapped.detail = detailFromBody ?? message
  if (typeof response?.status === 'number') {
    wrapped.status = response.status
  }
  wrapped.data = data
  Object.defineProperty(wrapped, 'cause', {
    value: error,
    enumerable: false,
    configurable: true,
    writable: true,
  })
  return wrapped
}

const baseClient: HttpClient = createHttpClient({
  baseURL: '/api',
  timeout: 10000,
  // Parent endpoints authenticate by parent code path parameter, never a teacher JWT.
  getToken: () => null,
  // Parent pages render errors inline (legacy behavior); never global-toast or redirect on 401.
  onError: () => {},
  onUnauthorized: () => {},
})

function wrapRequest<T>(promise: Promise<T>): Promise<T> {
  return promise.catch((error: unknown) => Promise.reject(toParentApiError(error)))
}

export const apiClient: HttpClient = {
  instance: baseClient.instance,
  get: <T = unknown>(url: string, config?: AxiosRequestConfig) =>
    wrapRequest<T>(baseClient.get<T>(url, config)),
  post: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    wrapRequest<T>(baseClient.post<T>(url, data, config)),
  put: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    wrapRequest<T>(baseClient.put<T>(url, data, config)),
  delete: <T = unknown>(url: string, config?: AxiosRequestConfig) =>
    wrapRequest<T>(baseClient.delete<T>(url, config)),
}

export default apiClient
