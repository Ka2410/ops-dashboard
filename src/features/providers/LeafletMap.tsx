'use client'
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { Minus, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Coords, Provider, ServiceRequest } from '@/shared/types'
import {
  coords, formatDistance, initials, prefersReducedMotion,
} from '@/features/ui/shared'
import {
  fetchRoute, haversineMeters, pointAtFraction, remainingPoints, routeProgress, type RoadRoute,
} from './routing'

export type MapProps = {
  providers: Provider[]
  selected: ServiceRequest | null
  hovered?: ServiceRequest | null
  selectedProvider: Provider | null
  /** Hover highlight only: never moves/zooms the camera. */
  hoveredProvider?: Provider | null
  onSelectProvider: (p: Provider) => void
  onSelectRequest?: (r: ServiceRequest) => void
  onHoverProvider?: (p: Provider | null) => void
  now: number
  /** All known requests: overview dots + busy providers' destinations. */
  requests?: ServiceRequest[]
  /** Toggling this resizes/refits the map (details panel open/close). */
  detailsOpen?: boolean
  /** Global totals for the counter strip. The strip must never silently
   *  follow a list filter/search; callers pass unfiltered counts. */
  globalCounts?: { available: number; busy: number; pending: number }
}

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
const CAIRO: L.LatLngExpression = [30.05, 31.25]
const BLUE = '#2f6bff'

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const CLOCK_SVG =
  '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'

type JobRoute = { route: RoadRoute; origin: Coords; destination: Coords }

export default function LeafletMap(props: MapProps) {
  const { providers, selected, hovered, selectedProvider, hoveredProvider, now, requests, detailsOpen, globalCounts } = props
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markersRef = useRef(new Map<string, L.Marker>())
  const iconHtmlRef = useRef(new Map<string, string>())
  const displayedRef = useRef(new Map<string, L.LatLng>())
  const targetRef = useRef(new Map<string, L.LatLng>())
  const routeGroupRef = useRef<L.LayerGroup | null>(null)
  const rafRef = useRef(0)
  const lastFitKeyRef = useRef('')
  const fittedOnceRef = useRef(false)
  const drawnRouteRef = useRef('')
  const callbacksRef = useRef(props)
  useEffect(() => { callbacksRef.current = props })

  // Road routes: selected request pickup->destination, and each busy
  // provider's road route from where it started the job to the destination.
  const [selectedRoute, setSelectedRoute] = useState<{ id: string; route: RoadRoute } | null>(null)
  const [jobRoutes, setJobRoutes] = useState<Record<string, JobRoute>>({})
  const [hoveredRoute, setHoveredRoute] = useState<{ id: string; route: RoadRoute } | null>(null)
  const [nearestRoad, setNearestRoad] = useState<{ id: string; meters: number; road: boolean } | null>(null)

  const stale = (p: Provider) => now - Date.parse(p.lastLocationAt) > 15_000
  const anchor = selected?.pickup ?? { lat: 30.05, lng: 31.25 }
  const nearest = useMemo(
    () =>
      (selected?.status !== 'pending' ? [] : providers)
        .filter((p) => p.status === 'available' && now - Date.parse(p.lastLocationAt) <= 15_000)
        .map((p) => ({ p, meters: Math.round(haversineMeters(anchor, p.location)) }))
        .sort((a, b) => a.meters - b.meters)[0] ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providers, anchor.lat, anchor.lng, now, selected?.status],
  )
  const busyJobs = useMemo(() => {
    const jobs = new Map<string, ServiceRequest>()
    for (const r of requests ?? []) if (r.status === 'accepted' && r.provider) jobs.set(r.provider.id, r)
    return jobs
  }, [requests])

  // Fetch OSRM road route for the selected request.
  useEffect(() => {
    if (!selected) return // stale route ignored by id check below
    let live = true
    fetchRoute(selected.pickup, selected.destination).then((route) => {
      if (live) setSelectedRoute({ id: selected.id, route })
    })
    return () => { live = false }
  }, [selected])

  // Hover preview: correct road route, camera untouched.
  useEffect(() => {
    if (!hovered || hovered.id === selected?.id) return
    let live = true
    fetchRoute(hovered.pickup, hovered.destination).then((route) => {
      if (live) setHoveredRoute({ id: hovered.id, route })
    })
    return () => { live = false }
  }, [hovered, selected?.id])

  // Fetch road routes for busy providers (once per job, from job-start origin).
  useEffect(() => {
    let live = true
    for (const p of providers) {
      const job = busyJobs.get(p.id)
      const key = job ? `${job.id}:${p.phase}` : ''
      if (!job || jobRoutes[key]) continue
      const origin = { ...p.location }
      const target = p.phase === 'to-pickup' ? job.pickup : job.destination
      fetchRoute(origin, target).then((route) => {
        if (live) setJobRoutes((prev) => {
          if (prev[key]) return prev
          const next = { ...prev, [key]: { route, origin, destination: target } }
          // Bounded: drop oldest finished-job routes on a long shift.
          const keys = Object.keys(next)
          for (const k of keys.slice(0, Math.max(0, keys.length - 24))) delete next[k]
          return next
        })
      })
    }
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers, busyJobs])

  // Nearest chip: road distance when OSRM answers, straight-line labelled approx otherwise.
  useEffect(() => {
    if (!nearest) return // stale value ignored by id check
    let live = true
    const { p } = nearest
    fetchRoute(p.location, anchor).then((route) => {
      if (live) setNearestRoad({ id: p.id, meters: Math.round(route.distanceMeters), road: route.road })
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearest?.p.id, anchor.lat, anchor.lng])

  /** Where a provider should be drawn: snapped onto its road route when busy. */
  const progressRef = useRef(new Map<string, number>())
  const jobFraction = (key: string, points: Coords[], at: Coords) => {
    // Monotonic per job leg: drawn progress never slides backwards.
    const next = Math.max(progressRef.current.get(key) ?? 0, routeProgress(points, at))
    progressRef.current.set(key, next)
    return next
  }
  const drawnPosition = (p: Provider): { point: Coords; heading?: number } => {
    const job = busyJobs.get(p.id)
    const jr = job ? jobRoutes[`${job.id}:${p.phase}`] : undefined
    if (p.status === 'busy' && job && jr) {
      const fraction = jobFraction(`${job.id}:${p.phase}`, jr.route.points, p.location)
      const { point, heading } = pointAtFraction(jr.route.points, fraction)
      return { point, heading }
    }
    return { point: p.location }
  }

  // ---- map init (once) ----
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, {
      center: CAIRO, zoom: 12, zoomControl: false, attributionControl: true,
      scrollWheelZoom: true, zoomSnap: 0.25,
    })
    map.attributionControl.setPrefix(false)
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map)
    routeGroupRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    const ro = new ResizeObserver(() => map.invalidateSize({ animate: false }))
    ro.observe(containerRef.current)
    const markers = markersRef.current
    const iconHtml = iconHtmlRef.current
    return () => {
      markers.clear(); iconHtml.clear(); ro.disconnect()
      cancelAnimationFrame(rafRef.current)
      map.remove(); mapRef.current = null
    }
  }, [])

  // Auto-fit the work area once, so markers start spread over the
  // viewport instead of overlapping at the default center zoom.
  useEffect(() => {
    const map = mapRef.current
    if (!map || fittedOnceRef.current || providers.length === 0 || selected || selectedProvider) return
    fittedOnceRef.current = true
    const bounds = L.latLngBounds(providers.map((p) => [p.location.lat, p.location.lng] as L.LatLngExpression))
    map.fitBounds(bounds, { padding: [56, 56], maxZoom: 13, animate: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers.length])

  // ---- provider markers: icons + smooth glide along road geometry ----
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const reduced = prefersReducedMotion()
    const seen = new Set<string>()

    for (const p of providers) {
      seen.add(p.id)
      const { point, heading } = drawnPosition(p)
      const target = L.latLng(point.lat, point.lng)
      targetRef.current.set(p.id, target)
      if (!displayedRef.current.has(p.id) || reduced) displayedRef.current.set(p.id, target)

      const isStale = stale(p)
      const ring = isStale ? '#9aa0aa' : p.status === 'available' ? '#22a06b' : p.status === 'busy' ? BLUE : '#9aa0aa'
      const isSel = selectedProvider?.id === p.id || hoveredProvider?.id === p.id
      const isNearest = nearest?.p.id === p.id
      const distLabel = isNearest
        ? nearestRoad?.id === p.id
          ? `${nearestRoad.road ? '' : '≈ '}${formatDistance(nearestRoad.meters)}`
          : formatDistance(nearest.meters)
        : ''
      const html = `<div class="pmark${isStale ? ' stale' : ''}${isSel ? ' sel' : ''}" style="--ring:${ring}">
        ${isNearest ? `<span class="chip dist">${distLabel}</span><span class="chip nearest">Nearest</span>` : ''}
        ${(p.status === 'available' || isSel) && !isStale ? '<span class="pulse"></span>' : ''}
        ${p.status === 'busy' && heading !== undefined && !isStale
          ? `<span class="heading" style="transform:rotate(${Math.round(heading / 15) * 15}deg)"></span>` : ''}
        <span class="face" style="background:${ring}">${esc(initials(p.name))}</span>
        ${isStale ? `<span class="clock">${CLOCK_SVG}</span>` : ''}
      </div>`
      const icon = L.divIcon({ className: '', html, iconSize: [44, 44], iconAnchor: [22, 22] })

      let marker = markersRef.current.get(p.id)
      if (!marker) {
        marker = L.marker(displayedRef.current.get(p.id)!, { icon, keyboard: true, title: p.name }).addTo(map)
        const id = p.id
        marker.on('click', () => {
          const current = callbacksRef.current.providers.find((x) => x.id === id)
          if (current) callbacksRef.current.onSelectProvider(current)
        })
        marker.on('mouseover', () => {
          const current = callbacksRef.current.providers.find((x) => x.id === id)
          if (current) callbacksRef.current.onHoverProvider?.(current)
        })
        marker.on('mouseout', () => callbacksRef.current.onHoverProvider?.(null))
        markersRef.current.set(p.id, marker)
        iconHtmlRef.current.set(p.id, html)
      } else if (iconHtmlRef.current.get(p.id) !== html) {
        marker.setIcon(icon)
        iconHtmlRef.current.set(p.id, html)
      }
      const job = busyJobs.get(p.id)
      const tip = `<strong>${esc(p.name)}</strong><br>${isStale ? 'Stale location' : esc(p.status)}` +
        `${job ? ` · heading to ${job.id}` : ''} · ${formatDistance(Math.round(haversineMeters(anchor, p.location)))} away` +
        `<br><span style="opacity:.65">${coords(p.location)}</span>`
      if (marker.getTooltip()) marker.setTooltipContent(tip)
      else marker.bindTooltip(tip, { className: 'ops-tip', direction: 'top', offset: [0, -24], opacity: 1 })
      marker.setZIndexOffset(isSel ? 1000 : isNearest ? 500 : 0)
    }
    for (const [id, marker] of markersRef.current) {
      if (!seen.has(id)) {
        marker.remove()
        markersRef.current.delete(id); iconHtmlRef.current.delete(id)
        displayedRef.current.delete(id); targetRef.current.delete(id)
      }
    }

    if (reduced) {
      for (const [id, marker] of markersRef.current) {
        const t = targetRef.current.get(id)
        if (t) marker.setLatLng(t)
      }
      return
    }
    cancelAnimationFrame(rafRef.current)
    let last = performance.now()
    const step = (t: number) => {
      const dt = Math.min(100, t - last)
      last = t
      const k = 1 - Math.exp(-dt / 420)
      let moving = false
      for (const [id, marker] of markersRef.current) {
        const cur = displayedRef.current.get(id)
        const target = targetRef.current.get(id)
        if (!cur || !target) continue
        const next = L.latLng(cur.lat + (target.lat - cur.lat) * k, cur.lng + (target.lng - cur.lng) * k)
        if (Math.abs(target.lat - next.lat) + Math.abs(target.lng - next.lng) > 1e-7) moving = true
        else { next.lat = target.lat; next.lng = target.lng }
        displayedRef.current.set(id, next)
        marker.setLatLng(next)
      }
      if (moving) rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers, selectedProvider?.id, hoveredProvider?.id, nearest?.p.id, nearestRoad, now, jobRoutes, busyJobs])

  // ---- routes, pins, overview request dots ----
  useEffect(() => {
    const map = mapRef.current
    const group = routeGroupRef.current
    if (!map || !group) return
    group.clearLayers()
    const reduced = prefersReducedMotion()
    const toLatLng = (pts: Coords[]) => pts.map((c) => [c.lat, c.lng] as L.LatLngExpression)

    const pin = (c: Coords, kind: 'pickup' | 'dest', label: string) => {
      const m = L.marker([c.lat, c.lng], {
        interactive: false, zIndexOffset: 800,
        icon: L.divIcon({
          className: '',
          html: `<div class="pin ${kind}"><span class="shadow"></span><span class="head"></span><span class="dot"></span></div>`,
          iconSize: [30, 38], iconAnchor: [15, 36],
        }),
      }).addTo(group)
      m.bindTooltip(`${label}<small>${coords(c)}</small>`, {
        className: 'route-tip', direction: 'top', offset: [0, -38], permanent: true, opacity: 1,
      })
    }

    // Overview (nothing selected): every active request as a dot, busy road
    // routes thin + dotted ahead of each provider.
    if (!selected && !selectedProvider) {
      for (const r of requests ?? []) {
        if (r.status !== 'pending' && r.status !== 'accepted') continue
        const dot = L.circleMarker([r.pickup.lat, r.pickup.lng], {
          radius: 6, weight: 2.5, color: '#fff',
          fillColor: r.status === 'pending' ? '#f5b301' : BLUE, fillOpacity: 1,
        }).addTo(group)
        dot.bindTooltip(`<strong>${r.id}</strong> · ${r.status}<br>${esc(r.customerName)}`,
          { className: 'ops-tip', direction: 'top', offset: [0, -8], opacity: 1 })
        dot.on('click', () => callbacksRef.current.onSelectRequest?.(r))
      }
    }

    // Busy providers' remaining road routes.
    for (const p of providers) {
      const job = busyJobs.get(p.id)
      const jr = job ? jobRoutes[`${job.id}:${p.phase}`] : undefined
      if (p.status !== 'busy' || !job || !jr) continue
      if (selected && selected.id !== job.id) continue
      const fraction = jobFraction(`${job.id}:${p.phase}`, jr.route.points, p.location)
      const remaining = remainingPoints(jr.route.points, fraction)
      const isSelProvider = selectedProvider?.id === p.id || hoveredProvider?.id === p.id
      L.polyline(toLatLng(remaining), {
        color: BLUE, weight: isSelProvider ? 4.5 : 3, opacity: isSelProvider ? 0.95 : 0.55,
        dashArray: isSelProvider ? undefined : '2 7', lineCap: 'round', lineJoin: 'round',
      }).addTo(group)
      if (isSelProvider) pin(p.phase === 'to-pickup' ? job.pickup : job.destination, p.phase === 'to-pickup' ? 'pickup' : 'dest', `${p.name} heading to`)
    }

    if (hovered && hovered.id !== selected?.id) {
      const hr = hoveredRoute?.id === hovered.id ? hoveredRoute.route : null
      const pts = hr ? toLatLng(hr.points)
        : [[hovered.pickup.lat, hovered.pickup.lng], [hovered.destination.lat, hovered.destination.lng]] as L.LatLngExpression[]
      L.polyline(pts, { color: BLUE, weight: 9, opacity: 0.16, lineCap: 'round', lineJoin: 'round' }).addTo(group)
      L.polyline(pts, {
        color: BLUE, weight: 4, opacity: 0.85, dashArray: hr ? undefined : '1 8', lineCap: 'round', lineJoin: 'round',
      }).addTo(group)
      pin(hovered.pickup, 'pickup', 'Pickup')
      pin(hovered.destination, 'dest', 'Destination')
    }

    if (selected) {
      const route = selectedRoute?.id === selected.id ? selectedRoute.route : null
      const pts = route ? toLatLng(route.points)
        : [[selected.pickup.lat, selected.pickup.lng], [selected.destination.lat, selected.destination.lng]] as L.LatLngExpression[]
      L.polyline(pts, { color: BLUE, weight: 13, opacity: 0.18, lineCap: 'round', lineJoin: 'round' }).addTo(group)
      const main = L.polyline(pts, { color: BLUE, weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(group)
      if (!reduced && route && drawnRouteRef.current !== selected.id) {
        drawnRouteRef.current = selected.id
        const el = main.getElement() as SVGPathElement | undefined
        if (el) {
          const len = el.getTotalLength()
          el.style.strokeDasharray = `${len}`
          el.style.strokeDashoffset = `${len}`
          el.getBoundingClientRect()
          el.style.transition = 'stroke-dashoffset .95s cubic-bezier(.22,1,.36,1)'
          el.style.strokeDashoffset = '0'
          setTimeout(() => { el.style.strokeDasharray = ''; el.style.transition = '' }, 1050)
        }
      }
      pin(selected.pickup, 'pickup', 'Pickup')
      pin(selected.destination, 'dest', 'Destination')
    }
  }, [selected, selectedRoute, hovered, hoveredRoute, selectedProvider, hoveredProvider, requests, providers, busyJobs, jobRoutes])

  // ---- camera ----
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const reduced = prefersReducedMotion()
    const fit = (bounds: L.LatLngBounds) => {
      if (!reduced) map.flyToBounds(bounds, { paddingTopLeft: [40, 70], paddingBottomRight: [40, window.innerWidth < 768 ? Math.round(window.innerHeight * 0.62) : 56], duration: 0.8, maxZoom: 15 })
      else map.fitBounds(bounds, { paddingTopLeft: [40, 70], paddingBottomRight: [40, window.innerWidth < 768 ? Math.round(window.innerHeight * 0.62) : 56], maxZoom: 15 })
    }
    if (selected) {
      const key = `req:${selected.id}`
      if (lastFitKeyRef.current !== key) {
        lastFitKeyRef.current = key
        fit(L.latLngBounds([selected.pickup.lat, selected.pickup.lng], [selected.destination.lat, selected.destination.lng]))
      }
    } else if (selectedProvider) {
      const key = `prv:${selectedProvider.id}`
      if (lastFitKeyRef.current !== key) {
        lastFitKeyRef.current = key
        const dest: L.LatLngExpression = [selectedProvider.location.lat, selectedProvider.location.lng]
        if (reduced) map.panTo(dest, { animate: false })
        else map.panTo(dest, { animate: true, duration: 0.6 })
      }
    } else if (providers.length && lastFitKeyRef.current !== 'overview') {
      lastFitKeyRef.current = 'overview'
      const pts: L.LatLngExpression[] = providers.map((p) => [p.location.lat, p.location.lng])
      for (const r of requests ?? []) {
        if (r.status === 'pending' || r.status === 'accepted') {
          pts.push([r.pickup.lat, r.pickup.lng], [r.destination.lat, r.destination.lng])
        }
      }
      fit(L.latLngBounds(pts))
    }
  }, [selected, selectedProvider, providers, requests])

  useEffect(() => {
    const map = mapRef.current
    if (!map || detailsOpen === undefined) return
    const timers = [60, 280, 540].map((ms) =>
      setTimeout(() => {
        map.invalidateSize({ animate: false })
        if (ms === 540 && selected) {
          const bounds = L.latLngBounds(
            [selected.pickup.lat, selected.pickup.lng],
            [selected.destination.lat, selected.destination.lng],
          )
          if (prefersReducedMotion()) map.fitBounds(bounds, { paddingTopLeft: [40, 70], paddingBottomRight: [40, window.innerWidth < 768 ? Math.round(window.innerHeight * 0.62) : 56], maxZoom: 15 })
          else map.flyToBounds(bounds, { paddingTopLeft: [40, 70], paddingBottomRight: [40, window.innerWidth < 768 ? Math.round(window.innerHeight * 0.55) : 56], duration: 0.6, maxZoom: 15 })
        }
      }, ms),
    )
    return () => timers.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailsOpen])

  const available = globalCounts?.available ?? providers.filter((p) => p.status === 'available').length
  const busy = globalCounts?.busy ?? providers.filter((p) => p.status === 'busy').length
  const pending = globalCounts?.pending ?? (requests ?? []).filter((r) => r.status === 'pending').length

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[28px] shadow-(--shadow-float)">
      <div ref={containerRef} className="ops-map absolute inset-0 z-0"
        role="application"
        aria-label="Live provider map of Cairo. Provider details are also available in the list and cards." />

      {!selected && !selectedProvider && providers.length > 0 && (
        <div className="capsule pop-in pointer-events-none absolute top-[76px] left-3 z-[500] md:top-4 md:left-4 flex max-w-[calc(100%-32px)] flex-wrap items-center gap-x-3 gap-y-1 rounded-full px-3 py-2 text-xs font-semibold sm:gap-4 sm:px-4 sm:text-[12px]"
          aria-label={`${available} providers available, ${busy} busy, ${pending} pending requests`}>
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#22a06b]" />{available} available</span>
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#2f6bff]" />{busy} busy</span>
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#f5b301]" />{pending} pending</span>
        </div>
      )}


      <div className="capsule pointer-events-none absolute bottom-4 left-4 z-[500] hidden items-center gap-3 rounded-full px-4 py-2 text-xs font-semibold text-(--float-text) min-[400px]:flex">
        <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#22a06b]" />Available</span>
        <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#2f6bff]" />Busy</span>
        <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#9aa0aa]" />Stale</span>
      </div>

      <div className="absolute top-16 right-3 z-[450] md:top-auto md:right-4 md:bottom-10 flex flex-col items-center gap-3">
        <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}
          className="capsule flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">
          <Plus size={20} aria-hidden /></button>
        <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}
          className="capsule flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-[.98] focus-visible:outline-2 focus-visible:outline-(--accent)">
          <Minus size={20} aria-hidden /></button>
      </div>
    </div>
  )
}
