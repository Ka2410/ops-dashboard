# OpsBoard — Service Request Operations Dashboard (FE-ASMT-001)

Live operations board for a service-request platform: request board, real
road-route map of Cairo with live providers, request details, full searchable
table, role-based permissions, notifications, and real-time updates over SSE.
Synthetic demo data only. Next.js App Router, React, TypeScript, Tailwind,
TanStack Query/Table, Leaflet + OpenStreetMap, OSRM road routing.

## Setup and run

Node.js 22.12+.

```bash
npm install
cp .env.example .env.local   # optional; defaults work
npm run dev                  # http://localhost:3000
npm run build && npm run start
```

Test accounts (synthetic): Operations Admin `admin@example.com` / `Admin123!`;
Read-only Viewer `viewer@example.com` / `Viewer123!`.

## Tests

```bash
npm test            # Vitest: API rules, merge/dedupe, simulator invariants, components
npm run typecheck && npm run lint && npm run build
npx playwright install chromium   # one-time
npm run test:e2e    # Playwright critical flows; builds + starts on :3100, simulator frozen
```

Env vars (`.env.example`): `SESSION_TTL_SECONDS`, `COOKIE_SECURE`,
`SIMULATOR_AUTOSTART`, `SIMULATOR_TICK_MS`, `SIMULATOR_SEED`.

## Permission matrix

| Capability | Admin | Viewer |
| --- | --- | --- |
| Board, table, details, map, live updates, notifications | ✅ | ✅ (Read-only indicator) |
| Audit log (`/audit`, `GET /api/audit`) | ✅ | ❌ 403, nav hidden |
| Search / sort / filter / paginate / export CSV | ✅ | ✅ |
| Assign nearest provider (pending) | ✅ | ❌ no action buttons anywhere |
| Cancel pending request (confirmation) | ✅ | ❌ |
| `POST /api/requests/:id/assign-nearest` | 200 once; 409 not pending / no provider | 403 |
| `POST /api/requests/:id/cancel` | 200 once; 409 not pending | 403 |
| Unauthenticated | 401 | 401 |

Enforced in the mock API (`requireUser(req,'admin')`, origin check,
401/403/404/409) and mirrored in the UI — hiding buttons is never the
security boundary. Protected routes redirect to `/login`; expired sessions
return to login and the SSE stream closes.

## Logistics simulation state machine

One simulator tick = 3s of accelerated demo time.

```
Provider: available ─dispatch─▶ to-pickup ─arrive+pause─▶ delivering
          ▲                                                    │
          └────────────── delivered + pause ◀──────────────────┘
Request:  pending ─assigned─▶ accepted ─picked up─▶ accepted ─delivered─▶ completed
          cancelled: admin only, while pending
```

Invariants: a busy provider always has exactly one active shipment
(`activeRequestId`); an available provider has none; no request is ever
double-assigned. Seed state starts mid-cycle: 4 providers heading to pickup,
4 delivering, 2 available, a moderate pending queue, completed history.

- **Arrivals**: a new pending request every ~21–39s while pending is below
  the cap (14), with toast / Dynamic Island / bell notification.
- **Auto-dispatch**: a provider free for ~6s takes the nearest pending
  request while pending is above the floor (4), so the queue stays in a
  believable band — never all free with work waiting, never drained.
- **Manual dispatch**: Admin "Assign Nearest Provider" performs the same
  transition immediately via `POST /api/requests/:id/assign-nearest`
  (nearest available non-stale provider to pickup); shared 409 guards mean
  manual and auto dispatch cannot conflict.
- **Movement**: providers travel to pickup first, pause, then to
  destination, pause, then become available. The client snaps progress onto
  OSRM road geometry with heading along the road; labels show the phase
  (To pickup / Delivering / Available / Stale-offline).
- **Stale cycle**: one provider periodically stops reporting while available
  (~45s, location marked stale, excluded from assignment), then recovers.
- **Events**: created, assigned, picked up, delivered, cancelled, stale and
  recovered transitions publish SSE events feeding notifications, the
  Dynamic Island pill, and toasts. Counts always derive from the entities.

## Features

- Board: mixed-by-time cards, one search, status chips, SLA badge (pending
  over 30 min), hover route preview without camera movement, click for
  details, no auto-selection. Each control has exactly one job: nav is
  Board / Providers / All Requests; bell is notifications, not a filter.
- Map: real Leaflet/OSM; selected route follows roads (OSRM cached,
  curved fallback offline); busy providers' remaining road routes; nearest
  chip with road distance; Dynamic-Island live pill expands on events.
- Details: stats, progress timeline; admin Assign Nearest + Cancel as
  distinct actions; viewer read-only message only.
- All Requests page (`/requests`): KPI strip on top, full-width table with
  API search/filter/sort/pagination (filters in the URL), summary counts
  incl. SLA breaches, CSV export of current filter. Clicking a row returns
  to the Board with that request selected and its route shown
  (`/?selected=REQ-…`). The Board page itself is focused board + map with
  no long-scroll table. `/requests/[id]` remains the direct details page.
- Keyboard: Ctrl/Cmd+K search, arrows + Enter on board, `?` help, Esc closes.
- Design: Apple-style separated floating glass clusters, 8pt spacing, strict
  type hierarchy, 20–28px radii, press/hover feedback, friendly empty
  states, light theme with dark floating controls, softened dark theme with
  dark-glass controls (no white), responsive, reduced-motion respected.

## Architecture

- `src/app` — pages (`/` board, `/map` providers, `/requests` all-requests table,
  `/requests/[id]` details, `/welcome`, `/login`) and
  mock REST handlers (`/api/auth/*`, `/api/requests`, `/:id`, `/:id/cancel`,
  `/:id/assign-nearest`, `/summary`, `/api/providers`, `/api/events` SSE).
- `src/server` — seeded in-memory store (36 requests, 10 providers across
  Cairo), sessions, domain logic, event bus, deterministic simulator.
- `src/features` — board/table/details, Leaflet map + OSRM routing, live
  SSE provider with notifications, app shell, shared primitives.
- `src/shared/types.ts` — domain + live-event types.

## Real-time synchronization

SSE sends `hello` (store epoch), `ping` heartbeats, and `update` events with
`eventId`, `epoch`, `entityId`, `version`, full entity. Client dedupes by
`eventId`, merges by version (stale/older events never overwrite newer
state), and resyncs on reconnect/epoch change by cancelling in-flight
queries then refetching — a late REST response cannot win. Watchdog +
backoff reconnect; 401 returns to login; connection state is visible and
announced. Markers interpolate between updates along road geometry.

## Security notes

Opaque server-side session IDs in an `httpOnly` cookie; in production set
`COOKIE_SECURE=true`, `SameSite=Lax/Strict`, short TTL, rotate on login.
Mutations verify `Origin` vs `Host` (CSRF defense for this cookie mock API);
production should add CSRF tokens or Strict + custom-header checks.
Authorization is server-side on every route. No secrets in client code;
credentials and data are synthetic.

## Assumptions and limitations

Single Node process; in-memory state resets on restart. Tiles/OSRM need
internet (offline route fallback, approximate distances labelled).
Assign-nearest ranks by straight-line distance to pickup (road distance
shown in UI); production would rank by routed ETA. Notifications are
session-local. Simulation time is accelerated for demonstration.

## AI-assisted development disclosure

AI tools (Claude / Muse) were used for requirement analysis, planning,
implementation, design iteration, and tests, as permitted by the brief. The
candidate understands and can explain the implementation: architecture,
permissions, state machine, real-time merge/resync, routing, and tests are
documented above.

## UX journey (v8)
- **First-time onboarding** (`/welcome`): three skippable live-demo screens (route drawing + courier travelling + new-request pulse; Assign Nearest highlighting the nearest courier and drawing its route; Admin→Viewer morph where action buttons fade and the Read-only badge appears), each with its own calm map reaction shown once before login, stored in `localStorage` (`opsboard-welcome-done`); never shown again after skip/complete, replayable via "Watch intro" on the login page, and logged-in users are redirected away.
- **Premium login**: split layout with one-tap demo account chips (Admin/Viewer fill credentials) and a non-interactive live Leaflet mini-map preview of Cairo with an animated route (needs internet for tiles; gradient fallback offline).
- **First-login guided tour**: four steps (board, map, bell, details/actions), once only (`opsboard-tour-done`), skippable, Esc closes.
- **Connection story**: reconnecting/offline banner keeps last known data visible; "Back live — data resynced" confirms recovery after resync.
- **Request timeline**: created → assigned → picked up → delivered/cancelled with timestamps derived from `createdAt/acceptedAt/pickedUpAt/completedAt/cancelledAt`, plus the courier's current phase. Assumption: seeded historical requests may have approximate phase timestamps.
- **Providers page**: cards with phase, current shipment, deliveries today (seeded counter + completed in the latest 50 requests — an approximation in this mock), last update/stale; clicking flies to the courier.
- **KPI strip**: deliveries today, average waiting of all pending requests and SLA compliance = 100 × (1 − breaches / (pending + completed)) — all computed server-side in `/api/requests/summary`, count-up animated.
- **Command palette** (Ctrl/Cmd+K): search requests + providers, arrow-key navigation, Enter jumps to the selection.
- **Presentation mode**: map full width, board hidden, Esc exits.

## v11 — smarter dispatch & company-grade operations

- **Score-based dispatch**: couriers are ranked by distance, ETA to pickup,
  current load and deliveries-today fairness. The winning reason
  (e.g. "700 m away · ~3 min to pickup · available · 2 deliveries today")
  is shown in request details and written to the audit log. Manual
  "Assign Best Provider" and simulator auto-dispatch share this logic.
- **SLA priority**: pending requests within 8 minutes of the 30-minute SLA
  jump the queue (`sort=priority`), auto-assign immediately, and raise an
  anomaly alert. The board's Pending filter uses priority order; the
  default board stays mixed by request time.
- **Reassignment**: `POST /api/requests/:id/reassign` (Admin only; Viewer
  403, non-accepted 409) transfers a shipment to the best replacement —
  e.g. when a courier goes stale carrying it (simulated periodically).
- **Trip batching**: a second nearby pending request (pickups ≤1.4 km,
  destinations ≤2.2 km) rides along as ordered stop 2 on the same courier;
  shown in details/timeline and audited.
- **ETA with confidence**: accepted requests carry an ETA range from road
  distance and city speed, with an early delay-risk note when the high end
  exceeds 35 minutes.
- **Anomaly detection**: stale/stopped courier, SLA at risk and zone
  congestion publish live `alert` SSE events into notifications and the
  Dynamic Island (throttled per condition).
- **Load fairness & scorecard**: deliveries today and rating on the
  Providers page; dispatch scoring penalises loaded/high-delivery couriers.
- **Audit log** (`/audit`, `GET /api/audit`, Admin only — Viewer gets 403
  and no nav entry): login/logout, assign, cancel, reassign and batch
  changes with actor and timestamp.
- **Public tracking** (`/track/:id`, `GET /api/track/:id`): status, courier,
  ETA range, timeline and proof code — no customer name, no coordinates,
  no courier location, no account data. Polling stops once delivered/cancelled.
- **Pricing & zones**: price = zone base + road km × per-km rate, shown in
  details; out-of-zone pickups get the out-of-zone rate and are flagged.
  Zones/rates are fixed code defaults (`DEFAULT_ZONES`).
- **Proof of delivery**: a 4-digit code is recorded on completion and shown
  in details, timeline and the public tracking page.
- **Reports**: `GET /api/reports` downloads a CSV of courier performance,
  SLA breaches and status counts (button on Providers page).
- **PWA**: installable manifest. Company name and zone pricing are
  fixed code defaults applied to pricing/tracking.

Limitations: audit/state are in-memory (reset on restart);
dispatch distance is straight-line × road factor (OSRM is used for map
routes); batching is capped at two stops; proof code is synthetic, not a
customer-entered OTP; PWA has no offline service worker cache.

## v13 — QA review pass

Full client journey re-tested (welcome → admin assign/cancel/reassign →
viewer permission breaks → tracking → audit → table → providers → palette →
tour → notifications) plus edge cases and performance. Fixes include:
offline couriers are never auto-dispatched and recover after a reassign;
batched trips transfer as one group (stop 2 is never orphaned); manual
assign batches like auto-dispatch; audit log is Admin-only; public tracking
no longer exposes coordinates; login tolerates email case/spaces; hand-edited
table URLs are sanitised instead of erroring; CSV export covers every page of
the filter; KPIs come from the server summary; board show/hide toggle
above the +/− zoom controls with clean gaps; nearest-courier chip only
for a selected pending request; selected route draws once, not on every live
tick; routing/job-route caches are bounded and offline fallbacks expire;
theme transitions no longer repaint the whole tree; mobile sign-out via the
avatar menu; details page gained assign/reassign parity with the board.

### Responsive layout by breakpoint

- **Small phone (<400px)**: bottom nav bar with 40px targets (theme moves
  into the avatar menu), board capped with internal scroll above the map,
  details as a bottom sheet, KPI cards stack, table scrolls inside its own
  container only, intro map + copy stack, login single column.
- **Phone (400–768px)**: same structure with 44px targets and full nav.
- **Tablet (768–1024px)**: left glass rail nav, board/map stacked with
  capped heights, details as a floating right panel, providers list above map.
- **Laptop (1024–1280px)**: rail + 320px board + map, details float over
  the map so it keeps usable width.
- **Desktop (>1280px)**: rail + 384px board + map + 348px details column.
Map controls (board toggle above +/− zoom, legend, stats, live pill) keep
clear gaps at every width; the page itself never scrolls sideways.
