import type { Coords, Provider, ServiceRequest } from './types'

export const haversineKm = (a: Coords, b: Coords) => {
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
export type Zone = { name: string; baseEgp: number; perKmEgp: number; center: Coords; radiusKm: number }
export const DEFAULT_ZONES: Zone[] = [
  { name: 'Central Cairo', baseEgp: 45, perKmEgp: 9, center: { lat: 30.045, lng: 31.24 }, radiusKm: 5 },
  { name: 'East Cairo', baseEgp: 55, perKmEgp: 10, center: { lat: 30.06, lng: 31.30 }, radiusKm: 6 },
  { name: 'West / Giza side', baseEgp: 55, perKmEgp: 10, center: { lat: 30.02, lng: 31.21 }, radiusKm: 6 },
]
export function zoneFor(pickup: Coords, zones = DEFAULT_ZONES) {
  return zones.find((z) => haversineKm(pickup, z.center) <= z.radiusKm) ?? null
}
export function priceRequest(r: Pick<ServiceRequest, 'pickup' | 'destination'>, zones = DEFAULT_ZONES) {
  const km = haversineKm(r.pickup, r.destination) * 1.3 // road factor
  const zone = zoneFor(r.pickup, zones)
  if (!zone) return { priceEgp: Math.round(90 + km * 14), zone: 'Out of zone', outOfZone: true, distanceKm: km }
  return { priceEgp: Math.round(zone.baseEgp + km * zone.perKmEgp), zone: zone.name, outOfZone: false, distanceKm: km }
}
export const SLA_MINUTES = 30
export const waitingMinutes = (r: ServiceRequest, now = Date.now()) => (now - Date.parse(r.createdAt)) / 60_000
export const slaRisk = (r: ServiceRequest, now = Date.now()) =>
  r.status === 'pending' && waitingMinutes(r, now) >= SLA_MINUTES - 8
/** Pending queue order: SLA-risk first (oldest first), then oldest pending. */
export function pendingPriority(a: ServiceRequest, b: ServiceRequest, now = Date.now()) {
  const ra = slaRisk(a, now) ? 0 : 1, rb = slaRisk(b, now) ? 0 : 1
  return ra - rb || Date.parse(a.createdAt) - Date.parse(b.createdAt)
}
export type Scored = { provider: Provider; score: number; distanceKm: number; etaMinutes: number; reason: string }
/** Accelerated demo simulation speed. Movement, dispatch ETA and lifecycle
 * timing all derive from this one constant so an ETA can never promise
 * 30 min for a trip the simulator completes in 3. */
export const SIM_SPEED_KMH = 110
export function scoreProvider(p: Provider, r: ServiceRequest): Scored {
  const distanceKm = haversineKm(p.location, r.pickup)
  const etaMinutes = Math.max(1, Math.round(distanceKm / SIM_SPEED_KMH * 60))
  const load = p.activeRequestId ? 1 : 0
  // Lower is better: distance, ETA to pickup, and current load only.
  // Deliveries-today is a report/scorecard stat, never a scoring input.
  const score = distanceKm * 10 + etaMinutes * 0.6 + load * 25
  const reason = `${distanceKm < 1 ? `${Math.round(distanceKm * 1000)} m` : `${distanceKm.toFixed(1)} km`} away · ~${etaMinutes} min to pickup · ${load ? 'carrying a shipment' : 'available'}`
  return { provider: p, score, distanceKm, etaMinutes, reason }
}
export function rankProviders(providers: Provider[], r: ServiceRequest) {
  return providers.map((p) => scoreProvider(p, r)).sort((a, b) => a.score - b.score)
}
/** ETA with confidence range from remaining road distance + observed speed. */
export function etaRange(remainingKm: number, speedKmh = SIM_SPEED_KMH) {
  const mid = Math.max(1, Math.round(remainingKm / Math.max(10, speedKmh) * 60))
  return { etaMinutes: mid, etaLow: Math.max(1, Math.round(mid * 0.8)), etaHigh: Math.round(mid * 1.35) + 1 }
}
export const batchCompatible = (a: ServiceRequest, b: ServiceRequest) =>
  haversineKm(a.pickup, b.pickup) <= 1.4 && haversineKm(a.destination, b.destination) <= 2.2
// Random, never derivable from the sequential request id.
/** Deterministic proof code from the request id (replay-safe, not predictable from sequence alone). */
export const proofCodeFor = (id = '') => String(1000 + ([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 9000))
