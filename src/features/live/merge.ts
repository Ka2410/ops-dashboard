/** Keeps the newer entity, for both live events and late REST responses. Clear caches when the epoch changes. */
export function pickNewer<T extends { version: number }>(current: T | undefined, incoming: T): T {
  return current && current.version >= incoming.version ? current : incoming
}

/** Returns false for an eventId already seen; memory is bounded. */
export function createDeduper(limit = 500) {
  const seen = new Set<string>()
  return (eventId: string) => {
    if (seen.has(eventId)) return false
    seen.add(eventId)
    if (seen.size > limit) seen.delete(seen.values().next().value!)
    return true
  }
}

export function mergeList<T extends { id: string; version: number }>(current: T[] | undefined, incoming: T[]): T[] {
  // A REST snapshot is authoritative for its world. Version numbers are
  // only comparable inside one journal lineage: after a manual action (or
  // in another tab) the correct entity can carry a LOWER version than a
  // stale cached one, and pickNewer would freeze the old identity/status
  // forever. Keep object identity only when content is unchanged.
  const old = new Map(current?.map((x) => [x.id, x]))
  return incoming.map((x) => {
    const prev = old.get(x.id)
    return prev && JSON.stringify(prev) === JSON.stringify(x) ? prev : x
  })
}
