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
}
export type ProviderPhase = 'available' | 'to-pickup' | 'delivering' | 'offline'
export type Provider = {
  id: string; name: string; status: 'available' | 'busy' | 'offline'
  /** Logistics phase: available -> to-pickup -> delivering -> available. */
  phase: ProviderPhase
  /** Exactly one active shipment while busy; null while available. */
  activeRequestId: string | null
  location: Coords; lastLocationAt: string; version: number
}
export type LiveEvent = { eventId: string; epoch: string; occurredAt: string; entityId: string; version: number } & (
  | { type: 'request.updated'; data: ServiceRequest }
  | { type: 'provider.updated'; data: Provider }
)
