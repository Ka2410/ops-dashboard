export type Role = 'admin' | 'viewer'
export const STATUSES = ['pending', 'accepted', 'completed', 'cancelled'] as const
export type RequestStatus = (typeof STATUSES)[number]
export type Coords = { lat: number; lng: number }
export type ServiceRequest = {
  id: string; customerName: string; provider: { id: string; name: string } | null
  status: RequestStatus; pickup: Coords; destination: Coords
  createdAt: string; updatedAt: string
  acceptedAt: string | null; pickedUpAt: string | null; completedAt: string | null; cancelledAt: string | null
  version: number
  priceEgp?: number; zone?: string; outOfZone?: boolean
  dispatchReason?: string | null; etaMinutes?: number | null; etaLow?: number | null; etaHigh?: number | null
  proofCode?: string | null; batchId?: string | null; batchStop?: number | null
}
export type ProviderPhase = 'available' | 'to-pickup' | 'delivering' | 'offline'
export type Provider = {
  id: string; name: string; status: 'available' | 'busy' | 'offline'
  /** Logistics phase: available -> to-pickup -> delivering -> available. */
  phase: ProviderPhase
  /** Exactly one active shipment while busy; null while available. */
  activeRequestId: string | null
  location: Coords; lastLocationAt: string; version: number
  deliveriesToday?: number; rating?: number; batchRequestIds?: string[]
}
export type LiveEvent = { eventId: string; epoch: string; occurredAt: string; entityId: string; version: number } & (
  | { type: 'request.updated'; data: ServiceRequest }
  | { type: 'provider.updated'; data: Provider }
  | { type: 'alert'; data: { kind: string; text: string } }
)
export type AuditMeta = {
  providerId?: string; providerName?: string
  fromProviderId?: string; fromProviderName?: string
  customerName?: string; requestId?: string
  before?: string; after?: string
  score?: number; reason?: string
}
export type AuditEntry = { id: string; at: string; actor: string; action: string; entityId: string; detail: string; meta?: AuditMeta }
export type ServiceZone = { name: string; baseEgp: number; perKmEgp: number; center: Coords; radiusKm: number }
