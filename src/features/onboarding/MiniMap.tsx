'use client'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '@/features/ui/shared'

type LatLng = [number, number]
const ROUTE_A: LatLng[] = [[30.062, 31.218], [30.056, 31.230], [30.048, 31.238], [30.040, 31.248], [30.030, 31.258], [30.024, 31.266]]
const ROUTE_B: LatLng[] = [[30.018, 31.215], [30.028, 31.228], [30.038, 31.240], [30.050, 31.252], [30.062, 31.260]]
const ROUTE_C: LatLng[] = [[30.070, 31.270], [30.060, 31.258], [30.052, 31.246], [30.044, 31.234], [30.036, 31.224]]
const PICKUP: LatLng = [30.048, 31.238]
const NEAREST: LatLng = [30.056, 31.230]
const ASSIGN: LatLng[] = [NEAREST, [30.052, 31.234], PICKUP]
const CENTERS: Record<string, { center: LatLng; zoom: number }> = {
  '0': { center: [30.045, 31.242], zoom: 12 },
  '1': { center: [30.050, 31.236], zoom: 13 },
  '2': { center: [30.042, 31.244], zoom: 12 },
  login: { center: [30.045, 31.242], zoom: 12 },
}

const lerpRoute = (route: LatLng[], t: number): LatLng => {
  const segs = route.length - 1
  const pos = Math.min(segs - 0.0001, Math.max(0, t * segs))
  const i = Math.floor(pos), f = pos - i
  return [route[i][0] + (route[i + 1][0] - route[i][0]) * f,
          route[i][1] + (route[i + 1][1] - route[i][1]) * f]
}
const partialRoute = (route: LatLng[], t: number): LatLng[] => {
  const segs = route.length - 1
  const pos = Math.min(segs, Math.max(0, t * segs))
  const i = Math.floor(pos)
  return [...route.slice(0, i + 1), lerpRoute(route, t)]
}

/**
 * Living preview map. Scenes:
 *  step 0 — route draws itself, courier travels it, a new request pulses in.
 *  step 1 — nearest courier highlights, its route to pickup draws.
 *  step 2 — routes calm down (roles story plays in the overlay card).
 *  login  — several routes draw/fade in rotation, couriers keep moving.
 * All motion is slow and eased; reduced-motion renders a still scene.
 */
export function MiniMap({ className = '', scene = 'login' }: {
  className?: string; scene?: '0' | '1' | '2' | 'login'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const sceneRef = useRef(scene)
  useEffect(() => { sceneRef.current = scene }, [scene])

  useEffect(() => {
    let map: import('leaflet').Map | undefined
    let raf = 0
    let cancelled = false
    import('leaflet').then((L) => {
      if (cancelled || !ref.current) return
      const reduced = prefersReducedMotion()
      map = L.map(ref.current, {
        zoomControl: false, attributionControl: true, dragging: false,
        scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false,
      }).setView(CENTERS[sceneRef.current].center, CENTERS[sceneRef.current].zoom)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap' }).addTo(map)

      const dot = (color: string, label: string, size = 30) => L.divIcon({
        className: '',
        html: `<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:999px;background:${color};color:#fff;font:700 ${Math.round(size * 0.34)}px Inter,sans-serif;box-shadow:0 6px 16px rgba(0,0,0,.28);border:2px solid #fff">${label}</span>`,
        iconSize: [size, size], iconAnchor: [size / 2, size / 2],
      })
      const pulseIcon = L.divIcon({
        className: '',
        html: `<span class="mini-pulse"><span class="mini-pulse-ring"></span><span class="mini-pulse-core">!</span></span>`,
        iconSize: [34, 34], iconAnchor: [17, 17],
      })

      const ghost = (route: LatLng[]) =>
        L.polyline(route, { color: '#2f6bff', weight: 4, opacity: 0.16, lineCap: 'round' }).addTo(map!)
      ghost(ROUTE_A); ghost(ROUTE_B); ghost(ROUTE_C)
      const drawnA = L.polyline([], { color: '#2f6bff', weight: 5, opacity: 0.95, lineCap: 'round' }).addTo(map)
      const drawnB = L.polyline([], { color: '#7c5cff', weight: 4, opacity: 0.8, lineCap: 'round' }).addTo(map)
      const drawnC = L.polyline([], { color: '#0ea5a4', weight: 4, opacity: 0.8, lineCap: 'round' }).addTo(map)
      const assignRoute = L.polyline([], { color: '#f59e0b', weight: 5, opacity: 0.95, dashArray: '2 9', lineCap: 'round' }).addTo(map)

      const courierA = L.marker(ROUTE_A[0], { icon: dot('#f59e0b', 'KT') }).addTo(map)
      const courierB = L.marker(ROUTE_B[0], { icon: dot('#7c5cff', 'YT', 26) }).addTo(map)
      const courierC = L.marker(ROUTE_C[0], { icon: dot('#22a06b', 'ST', 26) }).addTo(map)
      L.marker(ROUTE_A[0], { icon: dot('#2f6bff', 'P', 26) }).addTo(map)
      L.marker(ROUTE_A[ROUTE_A.length - 1], { icon: dot('#14161c', 'D', 26) }).addTo(map)
      const pickupPin = L.marker(PICKUP, { icon: dot('#2f6bff', 'P', 28), opacity: 0 }).addTo(map)
      const nearestRing = L.circle(NEAREST, { radius: 420, color: '#f59e0b', weight: 2, opacity: 0, fillColor: '#f59e0b', fillOpacity: 0 }).addTo(map)
      const newRequest = L.marker(ROUTE_A[4], { icon: pulseIcon, opacity: 0 }).addTo(map)

      let lastScene = ''
      const start = performance.now()
      const frame = (now: number) => {
        if (cancelled || !map) return
        if (document.hidden) { raf = requestAnimationFrame(frame); return }
        const t = (now - start) / 1000
        const s = sceneRef.current
        if (s !== lastScene) {
          lastScene = s
          const c = CENTERS[s]
          if (reduced) map.setView(c.center, c.zoom)
          else map.flyTo(c.center, c.zoom, { duration: 1.4, easeLinearity: 0.25 })
        }
        const cycle = (period: number, offset = 0) => ((t + offset) % period) / period
        const ease = (x: number) => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2

        if (s === '0' || s === 'login') {
          const p = ease(Math.min(1, cycle(11) / 0.72))
          drawnA.setLatLngs(partialRoute(ROUTE_A, p))
          courierA.setLatLng(lerpRoute(ROUTE_A, p))
          const pulsePhase = cycle(11)
          newRequest.setOpacity(pulsePhase > 0.18 && pulsePhase < 0.92 ? 1 : 0)
        }
        if (s === 'login') {
          const pb = ease(Math.min(1, cycle(13, 3) / 0.72))
          const pc = ease(Math.min(1, cycle(15, 6) / 0.72))
          drawnB.setLatLngs(partialRoute(ROUTE_B, pb)); courierB.setLatLng(lerpRoute(ROUTE_B, pb))
          drawnC.setLatLngs(partialRoute(ROUTE_C, pc)); courierC.setLatLng(lerpRoute(ROUTE_C, pc))
          drawnB.setStyle({ opacity: 0.35 + 0.45 * Math.sin(Math.min(1, cycle(13, 3)) * Math.PI) })
          drawnC.setStyle({ opacity: 0.35 + 0.45 * Math.sin(Math.min(1, cycle(15, 6)) * Math.PI) })
        } else if (s !== '1') {
          courierB.setOpacity(1); courierC.setOpacity(1)
          drawnB.setLatLngs(partialRoute(ROUTE_B, 0.55)); courierB.setLatLng(lerpRoute(ROUTE_B, 0.55))
          drawnC.setLatLngs(partialRoute(ROUTE_C, 0.4)); courierC.setLatLng(lerpRoute(ROUTE_C, 0.4))
        }
        if (s === '1') {
          const p = ease(Math.min(1, cycle(9) / 0.6))
          pickupPin.setOpacity(1)
          nearestRing.setStyle({ opacity: 0.85, fillOpacity: 0.10 + 0.06 * Math.sin(t * 1.6) })
          nearestRing.setRadius(380 + 60 * Math.sin(t * 1.6))
          assignRoute.setLatLngs(partialRoute(ASSIGN, p))
          courierA.setLatLng(lerpRoute(ASSIGN, p * 0.85)); courierA.setOpacity(1)
          courierB.setLatLng([30.041, 31.231]); courierB.setOpacity(0.32)
          courierC.setLatLng([30.055, 31.247]); courierC.setOpacity(0.32)
          drawnA.setLatLngs(partialRoute(ROUTE_A, 0.3))
          newRequest.setOpacity(0)
        } else {
          pickupPin.setOpacity(0)
          nearestRing.setStyle({ opacity: 0, fillOpacity: 0 })
          assignRoute.setLatLngs([])
        }
        if (s === '2') {
          drawnA.setLatLngs(ROUTE_A); drawnA.setStyle({ opacity: 0.45 })
          courierA.setLatLng(lerpRoute(ROUTE_A, 0.62))
          newRequest.setOpacity(0)
        } else {
          drawnA.setStyle({ opacity: 0.95 })
        }
        if (!reduced) raf = requestAnimationFrame(frame)
      }
      if (reduced) {
        drawnA.setLatLngs(ROUTE_A); courierA.setLatLng(lerpRoute(ROUTE_A, 0.6))
        drawnB.setLatLngs(ROUTE_B); courierB.setLatLng(lerpRoute(ROUTE_B, 0.5))
        drawnC.setLatLngs(ROUTE_C); courierC.setLatLng(lerpRoute(ROUTE_C, 0.5))
      } else {
        raf = requestAnimationFrame(frame)
      }
    }).catch(() => {})
    return () => { cancelled = true; cancelAnimationFrame(raf); map?.remove() }
  }, [])

  return <div ref={ref} aria-hidden className={`ops-map leaflet-container ${className}`}
    style={{ background: 'linear-gradient(150deg,#eaf3e4,#e8eef4 55%,#fdf3e3)' }} />
}
