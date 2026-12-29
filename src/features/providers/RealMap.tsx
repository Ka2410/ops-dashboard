'use client'
import dynamic from 'next/dynamic'
import type { MapProps } from './LeafletMap'

// Leaflet touches `window` on import, so the map is client-only (no SSR).
const LeafletMap = dynamic(() => import('./LeafletMap'), {
  ssr: false,
  loading: () => (
    <div role="status" aria-label="Loading map"
      className="skeleton flex h-full w-full items-center justify-center rounded-[28px] text-sm font-medium text-(--muted)">
      Loading map…
    </div>
  ),
})

export function RealMap(props: MapProps) {
  return <LeafletMap {...props} />
}
export type { MapProps }
