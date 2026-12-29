# Ops Dashboard (FE-ASMT-001) - work in progress

Node 22.12+. `npm install`, then `npm run dev`. Checks: `npm test`, `npm run typecheck`.

Test accounts (synthetic): `admin@example.com` / `Admin123!`, `viewer@example.com` / `Viewer123!`.

Done: seeded store, roles, protected pages, REST API, dashboard, details, cancellation, SSE with simulator and resync, coordinate map (SVG, no tiles), API and unit tests.

Not done yet: component and E2E tests, full security and architecture notes.

Limitations: single Node process; data resets on restart.

AI tools used: Claude (requirement analysis, planning, initial code).
