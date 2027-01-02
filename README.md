<div align="center">

# Routex — Real-Time Logistics Operations Platform

Dispatchers lose time when shipment status, courier locations, and deadlines live in separate places. Routex puts them on one live board: a request queue beside a real road-route map of Cairo, score-based courier assignment, SLA priority, an audit log, and public customer tracking — with role-based permissions enforced in the API.

[![Live Demo](https://img.shields.io/badge/Live_Demo-ops--dashboard--azure--six.vercel.app-000000?logo=vercel)](https://ops-dashboard-azure-six.vercel.app)

**▶ [Try the live demo](https://ops-dashboard-azure-six.vercel.app)** — no setup needed; test accounts are listed below.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwindcss&logoColor=white)
![TanStack Query](https://img.shields.io/badge/TanStack_Query-5-ff4154)
![TanStack Table](https://img.shields.io/badge/TanStack_Table-9-ff4154)
![Vitest](https://img.shields.io/badge/tests-63_passing-6e9f18?logo=vitest&logoColor=white)

![Routex live dispatch board over a real Cairo road map](docs/screenshots/03-board-light.jpg)

</div>

## Key engineering decisions

- **Score-based dispatch, explained.** Couriers are ranked by distance, ETA to pickup, and current load, with a human-readable reason for the pick — and pending requests nearing the 30-minute SLA jump the queue, auto-assign, and raise an alert.
- **Real-time sync that can't go backwards.** Server-Sent Events are deduplicated by `eventId` and merged by version, so a duplicate or stale event never overwrites newer state; on reconnect or epoch change the client refetches instead of trusting a late response.
- **Permissions in the API, not just the UI.** Every route checks the session and role server-side (401/403/404/409 where applicable); hiding a button is never the security boundary, and the public tracking page omits customer name, coordinates, and proof code.
- **One deterministic world.** State is a deterministic function of a 6-hour window anchor, tick, and a signed manual-action journal, so every page, tab, and serverless instance shows the same operation.

## Proof

63 Vitest tests cover API permission rules, event merge/dedupe, simulator invariants, and deterministic-world/journal replay; Playwright covers critical flows, and typecheck, lint, and build gate the code — see [Testing](#testing). The [live demo](https://ops-dashboard-azure-six.vercel.app) runs the same board and map.

---

## Table of contents

- [Visual tour](#visual-tour)
- [Highlights](#highlights)
- [Quick start](#quick-start)
- [Test accounts](#test-accounts)
- [Scripts](#scripts)
- [How it works](#how-it-works)
- [Permissions](#permissions)
- [API reference](#api-reference)
- [Real-time synchronization](#real-time-synchronization)
- [Security notes](#security-notes)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Environment variables](#environment-variables)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [AI-assisted development disclosure](#ai-assisted-development-disclosure)

> Built for technical assessment **FE-ASMT-001**. All data is synthetic; there is no production backend — a deterministic simulator and mock API stand in so the frontend can be evaluated end to end.

## Visual tour

Real screenshots of the running app (synthetic seed data). Each screen
maps to the FE-ASMT-001 requirement it proves — nothing here is a mockup.

| Screen | Requirement it proves |
| --- | --- |
| [Welcome](#1-welcome--onboarding) | First-visit experience, skippable intro |
| [Login](#2-login--roles) | Seeded Admin/Viewer accounts, protected routes |
| [Board light](#3-live-board--light) | Summary, searchable/filterable requests, live provider map |
| [Board dark](#4-live-board--dark) | Theme system, same live data |
| [Request details](#5-request-details--admin-actions) | Coordinates, provider, timestamps, Admin-only cancel/assign |
| [Providers](#6-providers--live-map) | ≥5 providers, status + last location, live marker updates |
| [All requests](#7-all-requests--table) | Sortable table, API-side pagination, 30+ seeded requests |
| [Audit log](#8-audit-log--admin-only) | Admin-only investigation center: summary, filters, hour timeline, before → after, CSV, live pause (Viewer gets `403`) |
| [Mobile](#9-mobile--board--providers) | Responsive layouts, bottom-sheet board, tab bar |
| [Customer tracking](#10-customer-tracking--public) | Public status page with no sensitive fields |

### 1. Welcome — onboarding
![Welcome onboarding with live route stage](docs/screenshots/01-welcome.jpg)
*Three-slide live intro, shown once and skippable — the product explains itself before login.*

### 2. Login — roles
![Login with demo Admin and Viewer accounts](docs/screenshots/02-login.jpg)
*Seeded Operations Admin and Read-only Viewer; expired sessions return here, transient errors do not.*

### 3. Live board — light
![Request board beside live Cairo map, light theme](docs/screenshots/03-board-light.jpg)
*Mixed-by-time request cards with SLA bars beside the live provider map; hover previews a route without moving the camera.*

### 4. Live board — dark
![Request board beside live map, dark theme](docs/screenshots/04-board-dark.jpg)
*Same live board in the dark glass theme; status colours stay meaningful in both.*

### 5. Request details — Admin actions
![Request details with route, timeline, assign and cancel](docs/screenshots/06-request-details.jpg)
*Pickup/destination coordinates, provider, timestamps, price, timeline — Assign Best Provider and Cancel are Admin-only and enforced by the API.*

### 6. Providers — live map
![Providers page with map, scorecards and daily summary](docs/screenshots/07-providers.jpg)
*Ten couriers with status and last-location freshness, moving along real road routes; stale couriers raise alerts.*

### 7. All requests — table
![All requests table with KPI strip and pagination](docs/screenshots/08-all-requests.jpg)
*Searchable, sortable, status-filterable TanStack Table with API-side pagination over 36+ seeded requests.*

### 8. Audit log — Admin only
![Admin audit log](docs/screenshots/09-audit-log.jpg)
*Investigation center over real operational events only: summary strip, search + type/actor/driver/time filters, hour-grouped timeline with expandable before → after, dispatch score/reason and request/driver/tracking links, CSV export, and a live pause that freezes reading while new events queue up. No login or Copilot-question noise.*

### 9. Mobile — board & providers
<p align="center">
  <img src="docs/screenshots/10-mobile-board.jpg" width="300" alt="Mobile board with bottom sheet and tab bar" />
  <img src="docs/screenshots/11-mobile-providers.jpg" width="300" alt="Mobile providers sheet over map" />
</p>

*Map-first mobile: draggable bottom sheet, tab bar with safe-area padding, 44px touch targets.*

### 10. Customer tracking — public
![Public customer tracking page](docs/screenshots/12-customer-tracking.jpg)
*Stage timeline for the customer (heading to pickup → in transit → delivered) with courier and ETA — no coordinates, proof code, or personal data.*


## Highlights

**Operations**
- **Live board + map** — mixed-by-time request cards beside a real
  Leaflet/OpenStreetMap map of Cairo; selected routes follow actual roads
  (OSRM, cached, curved fallback offline); hover previews a route without
  moving the camera.
- **Score-based dispatch** — couriers ranked by distance, ETA to pickup,
  and current load, with a human-readable
  reason ("700 m away · ~3 min to pickup · available") shown in details
  and written to the audit log. Manual and automatic dispatch share the
  same logic and conflict guards.
- **SLA priority** — pending requests nearing the 30-minute SLA jump the
  queue, auto-assign immediately, and raise an anomaly alert.
- **Reassignment & trip batching** — a shipment transfers to the best
  replacement when its courier goes stale; when no courier is free, a manual
  Admin assignment can add a request as ordered stop 2 on a busy
  courier with batch capacity (auto-dispatch never batches, so the
  pending queue is never hidden inside "accepted").
- **ETA with confidence**, anomaly detection (stopped courier, SLA at
  risk, zone congestion), zone pricing, proof-of-delivery code, CSV
  performance report, and an Admin-only audit log.
- **Public tracking page** (`/track/REQ-…`) — status, courier, ETA range,
  timeline, with no customer name, coordinates, proof code, or
  courier location exposed.

**Product experience**
- Three-slide live onboarding (once only, skippable, replayable), split
  login with one-tap demo accounts and a live mini-map, first-login
  guided tour, Ctrl/Cmd+K command palette, notifications with a
  Dynamic-Island live pill, light/dark themes, glass design system with
  one radius/spacing scale, and deliberate layouts for every breakpoint
  from small phone to desktop. Reduced-motion is respected throughout.

**Engineering**
- Permissions enforced server-side on every route (401/403/404/409);
  hiding buttons is never the security boundary.
- SSE real-time sync with event deduplication, version-ordered merging
  (stale events never overwrite newer state), epoch resync on reconnect.
- Searchable, sortable, filterable table with API-side pagination;
  filters live in the URL; CSV export covers the full filtered set.
- 63 Vitest tests (API rules, merge/dedupe, simulator invariants,
  deterministic-world/journal replay, verified mutations, pricing/dispatch
  logic, components) plus 13 Playwright critical flows.
- One deterministic world per 6-hour window (anchor + tick + signed
  per-browser journal, last 120 manual actions): every serverless
  instance, page and tab computes the identical state, and a mutation
  only reports success after replay verification reproduces its effect
  (otherwise an explicit `409`).

## Quick start

Requires **Node.js 22.12+**.

```bash
npm install
npm run dev        # http://localhost:3000
```

Production build:

```bash
npm run build
npm run start
```

First visit shows the onboarding intro; skip it or finish it, then sign
in with a test account below. Map tiles and road routing need internet;
offline, routes fall back to curved lines and distances are labelled
approximate.

## Test accounts

Synthetic demo accounts (seeded in the mock API):

| Role | Email | Password |
| --- | --- | --- |
| Operations Admin | `admin@example.com` | `Admin123!` |
| Read-only Viewer | `viewer@example.com` | `Viewer123!` |

Try both: the Viewer sees the same live board and map but no action
buttons anywhere, no audit log, and every mutation returns `403` from
the API.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server on http://localhost:3000 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run test` | Vitest suite (63 tests) |
| `npm run test:e2e` | Playwright critical flows (builds + starts on :3100, simulator frozen) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |

## How it works

```mermaid
flowchart LR
    subgraph Client["Browser — Next.js App Router"]
        UI["Board · Map · Table · Details<br/>Audit · Tracking"]
        RQ["TanStack Query cache"]
        SSE_C["LiveProvider<br/>dedupe + version merge"]
        UI <--> RQ
        SSE_C --> RQ
    end
    subgraph Server["Next.js route handlers (mock API)"]
        API["REST endpoints<br/>auth · requests · providers<br/>audit · reports · track"]
        STORE[("Deterministic world<br/>anchor + tick + journal")]
        SIM["Deterministic simulator<br/>logistics state machine"]
        BUS["Event bus"]
        API <--> STORE
        SIM --> STORE
        SIM --> BUS
        API --> BUS
    end
    RQ -- "fetch (cookie session)" --> API
    BUS -- "SSE /api/events" --> SSE_C
    UI -- "tiles + road geometry" --> EXT["OpenStreetMap · OSRM"]
```

A deterministic simulator drives a believable logistics cycle — a busy
courier always has exactly one shipment, new requests arrive while the
queue is below its cap, free couriers auto-dispatch while work waits —
and publishes every transition as an SSE event. The client merges events
into the TanStack Query cache by version, so the board, map, table,
notifications, and KPIs all stay consistent without polling or refresh.
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the state machine,
sync protocol, and design decisions in depth.

### Operations flow (who sends what to whom)

Each request is one shipment: a **customer/merchant** (the name on the
request) asks the company to move a parcel from a **pickup** point to a
**destination** point in Cairo. There is no separate merchant portal in
this assessment build — shipments enter three ways: the seeded day
(36 requests, 10 couriers), the simulator's new arrivals every ~21–39s
while the pending queue is below its cap, and `POST /api/requests`
(Admin, validated Cairo coordinates) for a merchant-created shipment.

```text
pending ──assign (score)──▶ accepted/to-pickup ──arrive──▶ picked up
   │                                                        │
   └──cancel (Admin, pending only)──▶ cancelled             ▼
                                              delivering ──arrive──▶ completed + proof code
```

- **Dispatch:** Admin "Assign Best Provider" or auto-dispatch picks a
  courier by score (distance, ETA, load) —
  never an offline/stale courier. Manual assignment with no free courier may batch as
  ordered stop 2 (capacity: 1 active + 1 batched, never more).
- **Courier lifecycle:** available → to-pickup → delivering →
  available, moving along real OSRM road routes on the map (straight-line
  fallback offline). A stale courier freezes, raises an anomaly alert,
  and Admin can reassign the whole trip; the freed courier recovers
  offline first. Pending work beside idle couriers auto-dispatches, and
  arrivals keep replenishing the queue, so the board never stalls.
- **SLA & pricing:** pending over 30 min breaches SLA (risk from 22 min,
  queue ordered risk-first). Price = zone base + road km × per-km rate
  (Central/East/West Cairo zones, out-of-zone surcharge).
- **Customer view:** `/track/:id` shows status, courier, ETA and
  timeline only — no coordinates, customer data, or proof code.

## Permissions

| Capability | Admin | Viewer |
| --- | --- | --- |
| Board, map, table, details, live updates, notifications | ✅ | ✅ read-only |
| Search / sort / filter / paginate / export CSV | ✅ | ✅ |
| Assign best provider (pending request) | ✅ | ❌ no buttons; API `403` |
| Cancel pending request (with confirmation) | ✅ | ❌ API `403` |
| Reassign shipment to best replacement | ✅ | ❌ API `403` |
| Audit log (`/audit`) | ✅ | ❌ nav hidden; API `403` |
| Unauthenticated | `401` | `401` |

Protected routes redirect to `/login`; an expired session returns to
login and closes the SSE stream. Sessions are stateless signed cookies
(HMAC-SHA256, `httpOnly`, `SameSite=Lax`, `Secure` in production) lasting
12 hours with sliding renewal on use — any server instance can verify a
session another instance issued, so login works on serverless hosting.

## API reference

All endpoints are Next.js route handlers under `src/app/api`. Mutations
verify the session, role, and request origin, and return
`401 / 403 / 404 / 409` where applicable.

| Method | Endpoint | Description | Access |
| --- | --- | --- | --- |
| `POST` | `/api/auth/login` | Sign in, sets session cookie | Public |
| `POST` | `/api/auth/logout` | Sign out | Signed in |
| `GET` | `/api/auth/me` | Current user | Signed in |
| `POST` | `/api/requests` | Create merchant shipment (priced, zoned, pending) | Admin |
| `GET` | `/api/requests` | Search, status filter, sort, API pagination + page metadata | Signed in |
| `GET` | `/api/requests/summary` | Status counts, KPI strip, SLA breaches | Signed in |
| `GET` | `/api/requests/:id` | Request details | Signed in |
| `POST` | `/api/requests/:id/assign-nearest` | Assign best-scoring provider (`409` if not pending / none free) | Admin |
| `POST` | `/api/requests/:id/cancel` | Cancel a pending request (`409` otherwise) | Admin |
| `POST` | `/api/requests/:id/reassign` | Transfer shipment to best replacement | Admin |
| `GET` | `/api/providers` | Providers with status and last location update | Signed in |
| `GET` | `/api/events` | SSE stream: `hello` (epoch), `ping`, `update`, `alert` | Signed in |
| `GET` | `/api/audit` | Audit log entries | Admin |
| `GET` | `/api/reports` | Courier performance / SLA CSV download | Signed in |
| `GET` | `/api/track/:id` | Public tracking payload (no sensitive fields) | Public |
| `POST` | `/api/copilot` | AI Ops Copilot answer / confirmed action | Signed in (actions Admin) |
| `GET` | `/api/preview` | Login-page live preview from the same world snapshot | Public |

Live events carry `eventId`, `epoch`, `entityId`, `version`, a
timestamp/sequence, and the full changed entity (status and/or
coordinates).

## Real-time synchronization

- SSE sends a `hello` with the store epoch, heartbeat `ping`s, and
  `update`/`alert` events.
- The client **dedupes by `eventId`** and **merges by `version`** — a
  duplicate or older event can never overwrite newer state.
- On reconnect or epoch change the client cancels in-flight queries and
  refetches, so a late REST response cannot win over fresher live data.
- A watchdog with backoff reconnects dropped streams; `401` returns to
  login. Connection state is visible (banner + live pill) and announced
  to assistive tech; last known data stays on screen while reconnecting,
  and recovery is confirmed once resynced.
- Map markers interpolate between updates along road geometry.

## Security notes

- Stateless signed session cookie (`v1.<payload>.<HMAC-SHA256>`, `httpOnly`,
  `SameSite=Lax`, `Secure` in production, 12 h sliding TTL). The signing
  secret comes from `SESSION_SECRET`; a documented dev-only fallback keeps
  local runs zero-setup, and **the production deployment sets a real
  `SESSION_SECRET`** (long random value, stored only in Vercel environment
  variables, never committed). The client confirms expiry twice via `/api/auth/me` before
  redirecting, so one transient `401` never bounces a signed-in user.
  Tampered or expired tokens are rejected, and the role is re-checked against the
  account record. Logout clears the cookie; a copied token remains valid
  until expiry (no server-side revocation list in this mock).
- Mutations verify `Origin` against `Host` (CSRF defense for this cookie
  mock API); production should add CSRF tokens or Strict + custom-header
  checks.
- Authorization is checked server-side on every route — the UI mirrors
  it, never replaces it.
- No secrets in client code; credentials and all data are synthetic.
- The public tracking endpoint deliberately omits customer name,
  coordinates, and courier location.

## Testing

```bash
npm test                          # Vitest — 63 tests
npm run typecheck && npm run lint && npm run build
npx playwright install chromium   # one-time
npm run test:e2e                  # Playwright critical flows
```

Vitest covers API permission rules, event merge/dedupe, simulator
invariants, deterministic-world identity/journal replay, verified
mutations (no false-success assign/cancel), dispatch scoring, SLA
priority, pricing, clean audit rules, tracking privacy/stages,
Copilot language/Demo behaviour, and component behaviour. Playwright (13 tests) covers board
filtering, the table page, error recovery, admin cancellation, viewer
read-only access, audit access, public tracking, duplicate/outdated
live events (injected over SSE), and no-horizontal-scroll/overlap at
360/430/768/1024/1280 px, with the simulator frozen for determinism.

## Project structure

```
src/
  app/
    (dashboard)/        Board, providers map, requests table/details, audit
    api/                Mock REST handlers + SSE events endpoint
    login/  welcome/    Sign-in and first-time onboarding
    track/[id]/         Public customer tracking page
  features/
    auth/               Login form, sign-out
    copilot/            AI Ops Copilot panel + assignment explanation
    live/               SSE provider, event merge logic
    onboarding/         Intro slides, mini-map
    providers/          Leaflet map, OSRM routing
    requests/           Board, table, details
    ui/                 App shell, logo, shared primitives
  server/               Seeded store, signed-cookie sessions, domain logic, simulator, event bus
  shared/               Domain + live-event types, pure logic
tests/                  Vitest suites
e2e/                    Playwright critical flows
docs/                   Architecture deep-dive
```

## Environment variables

Copy `.env.example` to `.env.local` to override; defaults work as-is.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SESSION_TTL_SECONDS` | `43200` (12 h) | Session lifetime, sliding on use |
| `SESSION_SECRET` | _(dev fallback)_ | Signs session cookies; set a long random value in production |
| `COOKIE_SECURE` | _(on in production)_ | `false` only for local prod builds over http; `true` forces it |
| `SIMULATOR_AUTOSTART` | `true` | `false` freezes live data (used by E2E) |
| `SIMULATOR_TICK_MS` | `3000` | Simulator tick (accelerated demo time) |
| `SIMULATOR_SEED` | `42` | Deterministic seed |
| `GEMINI_MODEL` | _(built-in default)_ | Optional Gemini model override |
| `GEMINI_API_KEY` | _(empty)_ | Optional AI Ops Copilot key (free at [Google AI Studio](https://aistudio.google.com/apikey)); server-side only, dashboard works fully without it |

## AI Ops Copilot (optional)

A sparkle button in the left rail (bottom row on mobile) opens an operations assistant that answers from a
minimized live snapshot (status counts, riskiest pending requests, provider
states, SLA, recent events — never secrets or customer personal data). It
also explains assignment decisions in request details and writes a daily
summary on the Providers page.

- **Setup:** create a free key at
  [Google AI Studio](https://aistudio.google.com/apikey), put
  `GEMINI_API_KEY=...` in `.env.local` (server-side only, never committed),
  and restart. Without a key it runs in **Demo mode**: rule-based smart answers from
  the live snapshot (riskiest request, available providers, daily summary,
  assignment explanation), clearly labeled Demo, with the same guardrails,
  roles. Adding the free key enables full AI.
- **Guardrails:** operations scope only; answers grounded in the snapshot
  with no invented numbers; replies in the question's language (Arabic
  questions get Arabic RTL answers, including in Demo mode); request
  data treated as data, not instructions; viewers are read-only; suggested
  actions need explicit admin confirmation and run through the existing
  APIs; the resulting assign/reassign is audit-logged as a real event,
  while copilot questions/suggestions never pollute the audit log.
- **Limits:** no cap on questions in the app; the free Gemini quota still
  applies upstream, and quota/network failures degrade to a calm fallback.

## Limitations

Stated plainly, as the brief asks:

- State is a deterministic function of (6-hour window anchor, 3s tick,
  signed manual-action journal cookie): every serverless instance computes
  the identical world, so identities/totals never flip and accepted never
  flips back to pending across instances, pages or tabs. History is never
  pruned inside a window; the world reseeds at each 6-hour boundary
  (02:00/08:00/14:00/20:00 Cairo). Manual actions are per-browser (last
  120 in a compact signed journal scoped to the window, replayed after
  their original tick; a mutation only reports success after replay
  verification reproduces its effect) and propagate to board,
  providers, tracking, audit and notifications in the same browser
  including other tabs; a different browser/device has its own journal
  and will not see them — the honest limit of a database-free demo.
  Production would use a database.
- Map tiles and OSRM routing need internet; offline there is a curved
  route fallback and distances are approximate.
- Dispatch ranking uses straight-line distance × road factor (the map
  itself draws real OSRM routes); production would rank by routed ETA.
- Trip batching is capped at two stops; the proof-of-delivery code is
  synthetic, not a customer-entered OTP.
- PWA manifest is installable but has no offline service-worker cache.
- Notifications are session-local; simulation time is accelerated for
  demonstration.

## Roadmap

- Persistent database + real WebSocket gateway behind the same event
  contract
- Routed-ETA dispatch ranking and multi-stop route optimization
- Customer notifications (SMS/WhatsApp) and driver mobile app
- Multi-tenant company settings: zones, pricing, branding, roles
- Offline PWA cache and background sync

## AI-assisted development disclosure

AI tools were used for planning, suggestions, and organization. I studied and designed the architecture, planned the logistics logic and UX, made every product decision, and reviewed and tested each iteration. I can explain and modify the full codebase.
