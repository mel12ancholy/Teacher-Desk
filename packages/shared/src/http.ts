import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios'

export interface HttpClientOptions {
  baseURL?: string
  timeout?: number
  getToken?: () => string | null
  onUnauthorized?: (error: unknown) => void
  onError?: (message: string, error: unknown) => void
  messages?: {
    networkError?: string
    requestFailed?: string
  }
  adapter?: AxiosRequestConfig['adapter']
}

export interface HttpClient {
  get<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T>
  post<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T>
  put<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T>
  delete<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T>
  instance: AxiosInstance
}

export interface PageResult<T> {
  items?: T[]
  data?: T[]
  total: number
  page?: number
  page_size?: number
  [key: string]: unknown
}

/**
 * Creates an Axios-based HTTP client whose methods resolve response.data directly.
 *
 * Error handling contract:
 * - Non-2xx responses with a non-empty string `response.data.detail` pass that detail to `onError`.
 * - Other HTTP error responses (including list-shaped FastAPI detail) use `messages.requestFailed`
 *   (default `'Request failed'`) for `onError`.
 * - 401 responses also call `onUnauthorized(error)` (both callbacks run on 401, then the original
 *   error is rejected).
 * - Errors without `response` (network failures) call `onError` with `messages.networkError`
 *   (default `'Network error'`), never raw stack traces or transport error strings.
 */
export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const instance = axios.create({
    baseURL: options.baseURL,
    timeout: options.timeout ?? 10000,
    ...(options.adapter !== undefined ? { adapter: options.adapter } : {}),
  })

  const networkMessage = options.messages?.networkError ?? 'Network error'
  const failedMessage = options.messages?.requestFailed ?? 'Request failed'

  instance.interceptors.request.use((config) => {
    const token = options.getToken?.()
    if (token) {
      config.headers.set('Authorization', `Bearer ${token}`)
    }
    return config
  })

  instance.interceptors.response.use(
    (response) => response.data,
    (error: unknown) => {
      const response = (error as { response?: { status?: number; data?: unknown } } | null | undefined)
        ?.response
      if (response) {
        const data = response.data as { detail?: unknown } | null | undefined
        const detail = data && typeof data === 'object' ? data.detail : undefined
        const message =
          typeof detail === 'string' && detail.length > 0 ? detail : failedMessage
        if (response.status === 401) {
          options.onUnauthorized?.(error)
        }
        options.onError?.(message, error)
      } else {
        options.onError?.(networkMessage, error)
      }
      return Promise.reject(error)
    },
  )

  // The response interceptor unwraps `response.data`; localize the type assertion to that boundary.
  const unwrap = async <T,>(request: Promise<unknown>): Promise<T> => (await request) as T

  return {
    instance,
    get: <T = unknown>(url: string, config?: AxiosRequestConfig) =>
      unwrap<T>(instance.request({ ...config, url, method: 'GET' })),
    post: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
      unwrap<T>(instance.request({ ...config, url, method: 'POST', data })),
    put: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
      unwrap<T>(instance.request({ ...config, url, method: 'PUT', data })),
    delete: <T = unknown>(url: string, config?: AxiosRequestConfig) =>
      unwrap<T>(instance.request({ ...config, url, method: 'DELETE' })),
  }
}
