'use client'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError } from '@/lib/api'

function onError(e: Error) {
  if (e instanceof ApiError && e.status === 401 && location.pathname !== '/login')
    location.assign(`/login?reason=expired&next=${encodeURIComponent(location.pathname + location.search)}`)
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 } },
  }))
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
