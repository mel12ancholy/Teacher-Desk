import '@testing-library/jest-dom/vitest'
import type { ReactElement, ReactNode } from 'react'
import { cleanup, render, type RenderResult } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { I18nextProvider } from 'react-i18next'
import { toast } from 'sonner'
import { afterEach } from 'vitest'
import { ensureI18nInitialized, i18n } from '@teacher-desk/i18n'
import { FeedbackHost } from '../../packages/ui/src/feedback/feedback'

function defineGlobalValue(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  })
  if (typeof window !== 'undefined' && window !== globalThis) {
    Object.defineProperty(window, name, {
      configurable: true,
      writable: true,
      value,
    })
  }
}

defineGlobalValue('matchMedia', (query: string): MediaQueryList => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => undefined,
  removeListener: () => undefined,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  dispatchEvent: () => false,
}) as MediaQueryList)

if (typeof globalThis.ResizeObserver !== 'function') {
  class TestResizeObserver {
    constructor(_callback: ResizeObserverCallback) {}
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  defineGlobalValue('ResizeObserver', TestResizeObserver)
}

if (typeof globalThis.PointerEvent !== 'function') {
  class TestPointerEvent extends MouseEvent {
    readonly pointerId: number
    readonly pointerType: string

    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 1
      this.pointerType = init.pointerType ?? 'mouse'
    }
  }
  defineGlobalValue('PointerEvent', TestPointerEvent)
}

for (const proto of [Element.prototype, HTMLElement.prototype]) {
  if (typeof proto.scrollIntoView !== 'function') {
    Object.defineProperty(proto, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: () => undefined,
    })
  }
  if (typeof proto.hasPointerCapture !== 'function') {
    Object.defineProperty(proto, 'hasPointerCapture', {
      configurable: true,
      writable: true,
      value: () => false,
    })
  }
  if (typeof proto.setPointerCapture !== 'function') {
    Object.defineProperty(proto, 'setPointerCapture', {
      configurable: true,
      writable: true,
      value: () => undefined,
    })
  }
  if (typeof proto.releasePointerCapture !== 'function') {
    Object.defineProperty(proto, 'releasePointerCapture', {
      configurable: true,
      writable: true,
      value: () => undefined,
    })
  }
}

afterEach(() => {
  cleanup()
  try {
    toast.dismiss()
  } catch {
    // Ignore toast teardown errors when Toaster is not mounted.
  }
  if (i18n.isInitialized && i18n.language !== 'zh-CN') {
    void i18n.changeLanguage('zh-CN')
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = 'zh-CN'
  }
  try {
    localStorage.clear()
  } catch {
    // Storage may be unavailable in non-browser test environments.
  }
  try {
    sessionStorage.clear()
  } catch {
    // Storage may be unavailable in non-browser test environments.
  }
})

export interface RenderWithProvidersOptions {
  route?: string
  locale?: string
  queryClient?: QueryClient
}

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  })
}

/**
 * Synchronous render helper wrapping i18next, TanStack Query and MemoryRouter, plus FeedbackHost.
 * i18n initialization uses `ensureI18nInitialized` (the synchronous core of `initI18n`) so
 * translations are ready on the very first render without async suspense.
 */
export function renderWithProviders(
  ui: ReactElement,
  options: RenderWithProvidersOptions = {},
): RenderResult {
  const { route = '/', locale = 'zh-CN', queryClient } = options
  const client = queryClient ?? createTestQueryClient()

  ensureI18nInitialized(locale)
  if (i18n.language !== locale) {
    void i18n.changeLanguage(locale)
  }

  function Providers({ children }: { children: ReactNode }) {
    return (
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[route]}>
            {children}
            <FeedbackHost />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>
    )
  }

  return render(ui, { wrapper: Providers })
}
