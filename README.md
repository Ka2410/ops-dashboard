# Ops Dashboard (FE-ASMT-001) — Routex v5

Service-request operations board: floating capsule navigation, request board,
real Leaflet map of Cairo with live providers, request details, full table,
and live updates over SSE. Synthetic demo data only.

## Run

Node 22.12+.

```bash
npm install
npm run dev        # http://localhost:3000
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

Test accounts (synthetic):

| Role | Email | Password |
| --- | --- | --- |
| Operations Admin | `admin@example.com` | `Admin123!` |
| Read-only Viewer | `viewer@example.com` | `Viewer123!` |

## Permission matrix

| Capability | Operations Admin | Read-only Viewer |
| --- | --- | --- |
| View board, table, details, map, live updates | ✅ | ✅ (read-only, "Read-only" indicator shown) |
| Search / sort / filter / paginate | ✅ | ✅ |
| Cancel a **pending** request (with confirmation) | ✅ | ❌ no cancel/action buttons anywhere |
| Cancel API (`POST /api/requests/:id/cancel`) | 200 once, then 409 if no longer pending | 403 `FORBIDDEN` |
| Unauthenticated API access | 401 | 401 |

Permissions are enforced in the mock API (`requireUser(req, 'admin')` on the
cancel route, 409 for non-pending, origin check, session expiry closing the
SSE stream) **and** in the UI (viewer never sees a cancel button). Protected
routes redirect to `/login`; expired sessions return to login with a notice.

## Map

Real Leaflet map (client-only via `next/dynamic`, `ssr: false`; Leaflet CSS
imported in the map component), CARTO light tiles
(`basemaps.cartocdn.com/light_all`, dark tiles in dark theme) with OSM/CARTO
attribution. All markers are `divIcon`s at true seeded Cairo coordinates
(lat ~30.00–30.09, lng ~31.19–31.26): gradient provider avatars with status
rings, stale provider faded with a clock badge, busy heading arrow + dashed
line to its job destination, Nearest + distance chips, hover tooltips, click
to open the provider card. Selected request shows pickup/destination pins and
a blue curved route with glow and draw animation; the camera fits the route,
and opening/closing details resizes (`invalidateSize`) and refits the map.
Provider positions glide between SSE updates (rAF interpolation).
`prefers-reduced-motion` disables draw/glide/entrance animation.

## Ordering & data

36 seeded requests (12 pending, 8 accepted, 10 completed, 6 cancelled),
10 providers (8 busy, 2 available, one goes stale). Statuses interleave by
request time — recent work is mostly pending/accepted, older work mostly
completed/cancelled, never grouped. Board and table default to
`createdAt` descending; the first pending request is auto-selected on load so
its route is visible immediately. A simulator ticks provider locations and
request transitions every 3s over SSE (dedupe + version merge + resync on
reconnect/epoch change).

## Layout

One floating glass capsule nav on the left (logo, board/tracking/table/
providers icons with light-blue active squares, pending bell badge, live dot,
theme toggle, avatar with role badge); bottom bar on mobile. Board, map,
details, search and table are floating rounded cards; details shrinks the map
on desktop and becomes a bottom sheet on mobile. Light/dark themes with a
toggle. Full table below the board: search, status filter, API sorting and
pagination, summary counts, empty/error states, toasts, keyboard navigation
(Ctrl+K search, arrow keys on the board).

## Limitations

Single Node process; in-memory store and sessions reset on restart. Map tiles
need internet access. Not done yet: component/E2E tests, full security and
architecture notes.

AI tools used: Claude / Muse (requirement analysis, planning, implementation).
