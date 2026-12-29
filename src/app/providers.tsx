'use client'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError } from '@/lib/api'
import { confirmSessionExpiredOnce } from '@/lib/session-guard'

function onError(e: Error) {
  if (!(e instanceof ApiError) || e.status !== 401 || location.pathname === '/login') return
  // Confirm twice via /api/auth/me first: one transient 401 must not
  // bounce a signed-in user to the login page.
  void confirmSessionExpiredOnce(e.url || 'query').then((expired) => {
    if (expired && location.pathname !== '/login')
      location.assign(`/login?reason=expired&next=${encodeURIComponent(location.pathname + location.search)}`)
  })
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 } },
  }))
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
