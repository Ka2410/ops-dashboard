# OpsBoard — Architecture

Deep-dive companion to the [README](../README.md): the logistics state
machine, real-time sync protocol, dispatch logic, and the design
decisions behind them.

## 1. Logistics state machine

One simulator tick is 3 seconds of accelerated demo time
(`SIMULATOR_TICK_MS`). The simulator is deterministic for a given
`SIMULATOR_SEED`, which keeps demos and tests reproducible.

```mermaid
stateDiagram-v2
    state Provider {
        [*] --> available
        available --> to_pickup: dispatch
        to_pickup --> delivering: arrive + pause
        delivering --> available: delivered + pause
        available --> stale: stops reporting
        stale --> available: recovers
    }
    state Request {
        [*] --> pending
        pending --> accepted: assigned
        accepted --> completed: delivered
        pending --> cancelled: Admin only
    }
```

**Invariants** (covered by simulator tests):

- A busy provider always has exactly one active shipment
  (`activeRequestId`); an available provider has none.
- No request is ever double-assigned; manual and automatic dispatch go
  through the same transition and the same `409` guards.
- An offline/stale provider is never dispatched, and recovers after a
  reassign cycle.
- A batched trip transfers as one group — stop 2 is never orphaned.

**Believable queue behaviour:** new requests arrive every ~21–39 s while
pending is below the cap (14). A free provider auto-dispatches immediately to the best pending
request, so the board never shows "everyone free with work waiting"
or a drained queue.
Seed state starts mid-cycle: providers heading to pickup, delivering,
and available, with a moderate pending queue and completed history at
realistic ages per status.

**Movement:** providers travel to pickup first, pause, then to the
destination, pause, then become available. The client snaps progress
onto OSRM road geometry with heading along the road; labels show the
phase (To pickup / Delivering / Available / Stale-offline).

## 2. Dispatch logic

Manual "Assign Best Provider" and simulator auto-dispatch share one
scoring function. Each available, non-stale courier is ranked by:

1. Distance to pickup (straight-line × road factor)
2. ETA to pickup at city speed
3. Current load

Deliveries-today is shown in reports and the provider scorecard only;
it never affects dispatch scoring.

The winning reason is rendered for humans ("700 m away · ~3 min to
pickup · available"), shown in request details and
written to the audit log, so an operator can always answer "why this
courier?".

**SLA priority:** a pending request within 8 minutes of the 30-minute
SLA jumps the queue (`sort=priority`), auto-assigns immediately, and
raises an anomaly alert. The board's Pending filter uses priority order;
the default board stays mixed by request time so it reads like a real
operations feed.

**Reassignment:** `POST /api/requests/:id/reassign` (Admin only; Viewer
`403`, non-accepted `409`) transfers a shipment to the best replacement —
the path used when a courier goes stale carrying it.

**Trip batching:** manual Admin assignment only — when no courier is
free, a pending request can ride as ordered stop 2 on a busy courier
with batch capacity; shown in details/timeline and audited. Capped at
two stops. Auto-dispatch never batches, so the pending queue is never
hidden inside "accepted".

**ETA & pricing:** accepted requests carry an ETA range from road
distance and city speed, with an early delay-risk note when the high end
exceeds 35 minutes. Price = zone base + road km × per-km rate;
out-of-zone pickups get the out-of-zone rate and are flagged. Zones and
rates are fixed code defaults.

## 3. Real-time synchronization

```mermaid
sequenceDiagram
    participant S as Simulator / API
    participant B as Event bus
    participant C as LiveProvider (client)
    participant Q as TanStack Query cache
    S->>B: transition (created/assigned/delivered/…)
    B-->>C: SSE update {eventId, epoch, entityId, version, entity}
    C->>C: dedupe by eventId
    C->>C: merge by version (older never wins)
    C->>Q: write merged entity
    Note over C,Q: board, map, table, KPIs, notifications<br/>all read from the same cache
    C--xB: connection drops
    C->>B: reconnect (watchdog + backoff)
    B-->>C: hello {epoch}
    C->>Q: cancel in-flight queries, refetch (resync)
```

Key decisions:

- **Full entity per event**, not diffs — merge logic stays trivial and
  order-safe; payloads are small at this scale.
- **Version-ordered merge** is the correctness core: duplicates and
  out-of-order delivery are expected on reconnect, so the client treats
  `version` as truth and discards anything older.
- **Epoch** identifies a store generation; a changed epoch (server
  restart) forces a full resync instead of merging across generations.
- **Resync cancels in-flight REST queries first**, so a late response
  cannot overwrite fresher live state.
- Connection state is a first-class UI concern: reconnecting banner
  keeps last known data visible, recovery is confirmed ("Back live —
  data resynced"), and changes are announced to assistive tech.

## 4. Permissions & security model

- Two seeded roles: **Operations Admin** and **Read-only Viewer**.
- Every route handler resolves the session and checks the role
  server-side (`requireUser(req, 'admin')` for mutations and audit);
  the UI mirrors permissions but is never the boundary.
- Stateless signed session cookie (`v1.<payload>.<HMAC-SHA256>`, `httpOnly`,
  `SameSite=Lax`, `Secure` in production, 12-hour sliding TTL re-issued on
  authenticated API use). Secret from `SESSION_SECRET` with a documented
  dev-only fallback; production must set a real secret. No server-side
  session store, so login works across serverless instances; logout clears
  the cookie (copied tokens live until expiry — no revocation list).
- Mutations verify `Origin` vs `Host` as CSRF defense for the cookie
  mock API; production adds CSRF tokens or Strict + custom-header checks.
- Error contract is uniform: `401` unauthenticated, `403` wrong role,
  `404` unknown entity, `409` state conflict (e.g. cancelling a
  non-pending request, assigning when no courier is free).
- Public tracking (`/api/track/:id`) returns a deliberately minimal
  payload: status, courier display name, ETA range, timeline — no
  customer name, coordinates, proof code, or courier location.

## 5. Frontend structure

- **App Router pages** are thin; feature modules own the behaviour:
  `features/requests` (board/table/details), `features/providers`
  (Leaflet map + OSRM routing), `features/live` (SSE provider + merge),
  `features/onboarding`, `features/auth`, `features/ui` (shell, shared
  primitives).
- **TanStack Query** is the single client data layer; SSE writes into
  the same cache REST reads from, so there is one source of truth.
- **TanStack Table** drives the All Requests page with API-side search,
  filter, sort, and pagination; filter state lives in the URL so views
  are shareable and survive reload. Hand-edited URLs are sanitised.
- **Map:** Leaflet + OpenStreetMap tiles; OSRM road geometry cached with
  bounded caches and expiring offline fallbacks. Hover previews never
  move the camera; the selected route draws once, not per live tick.
- **Design system:** one radius scale (28 panels / 20 cards / 999
  pills), 4/8 spacing grid, unified icon size/stroke, glass surfaces
  with a single hairline border and layered shadows that follow the
  curve, consistent hover/focus/press states, tabular numerals.
- **Responsive by breakpoint, not by accident:** small phone gets a
  bottom nav and bottom-sheet details; tablet stacks board over map;
  laptop floats details over the map; desktop uses a full details
  column. The page itself never scrolls sideways.

## 6. Testing strategy

- **Vitest (63 tests):** API permission matrix, event merge/dedupe,
  simulator invariants, deterministic-world identity/journal replay,
  verified mutations, dispatch scoring, SLA priority ordering,
  pricing/zones, clean audit rules, tracking privacy/stages, Copilot
  language/Demo behaviour, QA regressions, and component behaviour.
- **Playwright (13 tests):** critical flows — board filtering, table
  page, error recovery, successful admin cancellation, viewer read-only
  access, audit access, public tracking, duplicate/outdated live events
  injected over SSE, board-toggle/zoom spacing, and
  no-horizontal-scroll at 360/430/768/1024/1280 px. The simulator is
  frozen (`SIMULATOR_AUTOSTART=false`) so flows are deterministic.

## 7. Known limitations

Deterministic world (6-hour window anchor + tick + compact signed
per-browser journal cookie, last 120 manual actions replayed after
their original tick; mutations report success only after replay
verification), identical on every serverless instance, page and tab,
reseeding at each 6-hour boundary (02:00/08:00/14:00/20:00 Cairo); tiles/OSRM
need internet with an offline fallback; dispatch distance is
straight-line × road factor while the map draws real routes; batching
caps at two stops; the proof-of-delivery code is synthetic; the PWA has
no offline cache. Each is documented in the README with the production
replacement.
