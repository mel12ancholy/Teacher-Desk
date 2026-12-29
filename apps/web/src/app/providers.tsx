import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@teacher-desk/i18n'
import { FeedbackHost } from '@teacher-desk/ui'

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
      },
      mutations: {
        retry: false,
      },
    },
  })
}

export interface AppProvidersProps {
  children: ReactNode
}

/**
 * Wraps QueryClientProvider and I18nProvider and mounts FeedbackHost exactly once.
 * Router is intentionally outside AppProviders (main.tsx uses BrowserRouter; tests use MemoryRouter).
 */
export function AppProviders({ children }: AppProvidersProps) {
  const [queryClient] = useState(createAppQueryClient)

  return (
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        {children}
        <FeedbackHost />
      </QueryClientProvider>
    </I18nProvider>
  )
}
