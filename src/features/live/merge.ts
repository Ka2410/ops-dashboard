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
