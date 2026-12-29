import { describe, expect, it, vi } from 'vitest'
import type { AxiosAdapter, AxiosRequestConfig } from 'axios'
import { createHttpClient, type PageResult } from './index'

function makeHttpError(status: number, data: unknown): Error {
  const config = { url: '/items', method: 'get', headers: {} }
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    config,
    response: {
      data,
      status,
      statusText: 'Error',
      headers: {},
      config,
    },
  })
}

function adapterResolving(data: unknown, status = 200): AxiosAdapter {
  return async (config) => ({
    data,
    status,
    statusText: 'OK',
    headers: {},
    config,
  })
}

function adapterRejecting(error: unknown): AxiosAdapter {
  return async () => {
    throw error
  }
}

function headerValue(headers: unknown, name: string): unknown {
  if (!headers || typeof headers !== 'object') return undefined
  const maybeAxiosHeaders = headers as { get?: (key: string) => unknown }
  if (typeof maybeAxiosHeaders.get === 'function') {
    return maybeAxiosHeaders.get(name)
  }
  return (headers as Record<string, unknown>)[name]
}

describe('createHttpClient', () => {
  it('unwraps response.data for get/post/put/delete and returns the exact payload object', async () => {
    const payload = { code: 0, items: [1, 2, 3] }
    const seen: AxiosRequestConfig[] = []
    const adapter: AxiosAdapter = async (config) => {
      seen.push(config)
      return { data: payload, status: 200, statusText: 'OK', headers: {}, config }
    }

    const client = createHttpClient({ adapter, baseURL: '/api', timeout: 5000 })
    const getResult = await client.get<typeof payload>('/things')
    const postResult = await client.post<typeof payload>('/things', { name: 'a' })
    const putResult = await client.put<typeof payload>('/things/1', { name: 'b' })
    const deleteResult = await client.delete<typeof payload>('/things/1')

    expect(getResult).toBe(payload)
    expect(postResult).toBe(payload)
    expect(putResult).toBe(payload)
    expect(deleteResult).toBe(payload)
    expect(seen.map((config) => String(config.method).toLowerCase())).toEqual([
      'get',
      'post',
      'put',
      'delete',
    ])
    expect(client.instance.defaults.baseURL).toBe('/api')
    expect(client.instance.defaults.timeout).toBe(5000)
  })

  it('attaches Bearer token from getToken when present and omits it when null', async () => {
    const authHeaders: unknown[] = []
    const adapter: AxiosAdapter = async (config) => {
      authHeaders.push(headerValue(config.headers, 'Authorization'))
      return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config }
    }

    const withToken = createHttpClient({
      adapter,
      getToken: () => 'token-123',
    })
    await withToken.get('/me')
    expect(authHeaders[0]).toBe('Bearer token-123')

    const withoutToken = createHttpClient({
      adapter,
      getToken: () => null,
    })
    await withoutToken.get('/me')
    expect(authHeaders[1]).toBeUndefined()

    const noGetter = createHttpClient({ adapter })
    await noGetter.get('/public')
    expect(authHeaders[2]).toBeUndefined()
  })

  it('passes string FastAPI detail to onError on 400 and rejects with the original error', async () => {
    const error = makeHttpError(400, { detail: '错误详情' })
    const onError = vi.fn()
    const onUnauthorized = vi.fn()
    const client = createHttpClient({
      adapter: adapterRejecting(error),
      onError,
      onUnauthorized,
    })

    await expect(client.get('/items')).rejects.toBe(error)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('错误详情', error)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('uses fallback requestFailed message when detail is a list or non-string', async () => {
    const listError = makeHttpError(422, {
      detail: [{ loc: ['body', 'score'], msg: 'field required', type: 'missing' }],
    })
    const defaultOnError = vi.fn()
    const defaultClient = createHttpClient({
      adapter: adapterRejecting(listError),
      onError: defaultOnError,
    })
    await expect(defaultClient.post('/scores', {})).rejects.toBe(listError)
    expect(defaultOnError).toHaveBeenCalledWith('Request failed', listError)

    const customOnError = vi.fn()
    const customClient = createHttpClient({
      adapter: adapterRejecting(makeHttpError(500, { detail: 42 })),
      onError: customOnError,
      messages: { requestFailed: 'Localized request failure' },
    })
    await expect(customClient.get('/scores')).rejects.toBeInstanceOf(Error)
    expect(customOnError).toHaveBeenCalledWith('Localized request failure', expect.anything())
  })

  it('calls onUnauthorized on 401 and also onError for the non-2xx response', async () => {
    const error = makeHttpError(401, { detail: 'Not authenticated' })
    const onError = vi.fn()
    const onUnauthorized = vi.fn()
    const client = createHttpClient({
      adapter: adapterRejecting(error),
      onError,
      onUnauthorized,
    })

    await expect(client.get('/me')).rejects.toBe(error)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    expect(onUnauthorized).toHaveBeenCalledWith(error)
    expect(onError).toHaveBeenCalledWith('Not authenticated', error)
  })

  it('uses networkError message for network failures without leaking raw stack or connection text', async () => {
    const networkError = new Error('connect ECONNREFUSED 127.0.0.1:8000 at secret/path/stack.ts:1')
    const onError = vi.fn()
    const client = createHttpClient({
      adapter: adapterRejecting(networkError),
      onError,
      messages: { networkError: 'Localized network error' },
    })

    await expect(client.get('/slow')).rejects.toBe(networkError)
    expect(onError).toHaveBeenCalledTimes(1)
    const [message] = onError.mock.calls[0]
    expect(message).toBe('Localized network error')
    expect(message).not.toContain('ECONNREFUSED')
    expect(message).not.toContain('secret/path')
    expect(message).not.toContain('\n    at ')

    const defaultError = vi.fn()
    const defaultClient = createHttpClient({
      adapter: adapterRejecting(new Error('socket hang up')),
      onError: defaultError,
    })
    await expect(defaultClient.get('/slow')).rejects.toBeInstanceOf(Error)
    expect(defaultError).toHaveBeenCalledWith('Network error', expect.any(Error))
  })

  it('rejects cleanly when optional callbacks are omitted and exposes instance', async () => {
    const client = createHttpClient({ adapter: adapterRejecting(makeHttpError(500, {})) })
    expect(typeof client.instance.interceptors.response.use).toBe('function')
    await expect(client.get('/fail')).rejects.toBeInstanceOf(Error)

    const okClient = createHttpClient({ adapter: adapterResolving([1, 2]) })
    await expect(okClient.get<number[]>('/ok')).resolves.toEqual([1, 2])
  })

  it('supports PageResult shape with items, data, pagination and extra fields', () => {
    const page: PageResult<{ id: number }> = {
      items: [{ id: 1 }],
      total: 1,
      page: 1,
      page_size: 20,
      extra: 'meta',
    }
    expect(page.items?.[0]?.id).toBe(1)
    expect(page.total).toBe(1)
    expect(page.extra).toBe('meta')
  })

  it('defaults timeout to 10000ms when omitted and honors explicit timeout', () => {
    const defaultClient = createHttpClient()
    expect(defaultClient.instance.defaults.timeout).toBe(10000)
    const customClient = createHttpClient({ timeout: 2500 })
    expect(customClient.instance.defaults.timeout).toBe(2500)
  })
})
