'use client'
import type { Coords } from '@/shared/types'

export type RoadRoute = {
  points: Coords[]
  distanceMeters: number
  durationSeconds: number
  /** true when geometry came from OSRM road routing, false for fallback curve */
  road: boolean
}

const cache = new Map<string, Promise<RoadRoute>>()
const keyOf = (a: Coords, b: Coords) =>
  `${a.lat.toFixed(5)},${a.lng.toFixed(5)};${b.lat.toFixed(5)},${b.lng.toFixed(5)}`

export function haversineMeters(a: Coords, b: Coords) {
  const R = 6371000
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function curvedFallback(a: Coords, b: Coords): RoadRoute {
  const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }
  const dLat = b.lat - a.lat
  const dLng = b.lng - a.lng
  const len = Math.hypot(dLat, dLng) || 0.001
  const bend = len * 0.16
  const ctrl = { lat: mid.lat - (dLng / len) * bend, lng: mid.lng + (dLat / len) * bend }
  const points: Coords[] = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40
    const u = 1 - t
    points.push({
      lat: u * u * a.lat + 2 * u * t * ctrl.lat + t * t * b.lat,
      lng: u * u * a.lng + 2 * u * t * ctrl.lng + t * t * b.lng,
    })
  }
  const straight = haversineMeters(a, b)
  return { points, distanceMeters: straight, durationSeconds: straight / 9, road: false }
}

async function fetchOsrm(a: Coords, b: Coords): Promise<RoadRoute> {
  const url =
    `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}` +
    '?overview=full&geometries=geojson'
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`OSRM ${res.status}`)
  const body = (await res.json()) as {
    code?: string
    routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[]
  }
  const route = body.routes?.[0]
  if (body.code !== 'Ok' || !route?.geometry?.coordinates?.length) throw new Error('OSRM no route')
  return {
    points: route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    road: true,
  }
}

/** Road route via OSRM, cached per endpoint pair, curved-line fallback offline. */
export function fetchRoute(a: Coords, b: Coords): Promise<RoadRoute> {
  const key = keyOf(a, b)
  let hit = cache.get(key)
  if (!hit) {
    hit = fetchOsrm(a, b).catch(() => curvedFallback(a, b))
    cache.set(key, hit)
    if (cache.size > 200) cache.delete(cache.keys().next().value!) // bounded
    // A fallback curve must not stick forever: once back online, re-route.
    void hit.then((r) => { if (!r.road) setTimeout(() => cache.delete(key), 30_000) })
  }
  return hit
}

/** Cumulative distances along a polyline, in metres. */
export function cumulative(points: Coords[]): number[] {
  const out = [0]
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + haversineMeters(points[i - 1], points[i]))
  return out
}

/** Point + heading (degrees, 0 = north) at a 0..1 fraction of total length. */
export function pointAtFraction(points: Coords[], fraction: number): { point: Coords; heading: number } {
  if (points.length < 2) return { point: points[0] ?? { lat: 0, lng: 0 }, heading: 0 }
  const cum = cumulative(points)
  const total = cum[cum.length - 1] || 1
  const target = Math.min(1, Math.max(0, fraction)) * total
  let i = 1
  while (i < cum.length - 1 && cum[i] < target) i++
  const segLen = cum[i] - cum[i - 1] || 1
  const t = Math.min(1, Math.max(0, (target - cum[i - 1]) / segLen))
  const a = points[i - 1]
  const b = points[i]
  const point = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
  const heading =
    (Math.atan2((b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI
  return { point, heading }
}

/** Remaining polyline from a fraction onward (for drawing ahead of a moving provider). */
export function remainingPoints(points: Coords[], fraction: number): Coords[] {
  if (points.length < 2 || fraction <= 0) return points
  const { point } = pointAtFraction(points, fraction)
  const cum = cumulative(points)
  const total = cum[cum.length - 1] || 1
  const target = Math.min(1, fraction) * total
  const rest = points.filter((_, i) => cum[i] > target)
  return [point, ...rest]
}

/** Progress 0..1 of `current` on the straight line origin -> destination. */
export function straightProgress(origin: Coords, current: Coords, destination: Coords): number {
  const total = haversineMeters(origin, destination)
  if (!total) return 1
  const remaining = haversineMeters(current, destination)
  return Math.min(1, Math.max(0, 1 - remaining / total))
}

/** Progress of `current` projected onto the route geometry itself (nearest
 * segment), not the straight origin->destination line — a winding road can
 * no longer make the drawn courier jump forwards or backwards. */
export function routeProgress(points: Coords[], current: Coords): number {
  if (points.length < 2) return 0
  const cum = cumulative(points)
  const total = cum[cum.length - 1] || 1
  let best = Infinity, bestDist = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    const dx = (b.lng - a.lng) * 0.866, dy = b.lat - a.lat
    const len2 = dx * dx + dy * dy || 1e-12
    const t = Math.min(1, Math.max(0, (((current.lng - a.lng) * 0.866) * dx + (current.lat - a.lat) * dy) / len2))
    const px = a.lat + dy * t, py = a.lng + (b.lng - a.lng) * t
    const d = Math.hypot(current.lat - px, (current.lng - py) * 0.866)
    if (d < best) { best = d; bestDist = cum[i - 1] + (cum[i] - cum[i - 1]) * t }
  }
  return Math.min(1, Math.max(0, bestDist / total))
}
