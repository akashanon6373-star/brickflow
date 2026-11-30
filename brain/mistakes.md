# Known Mistakes & Fixes — BrickFlow

## `export const dynamic` breaks the build
- Problem: `next build` fails with "Route segment config dynamic is not compatible with cacheComponents".
- Cause: the scaffold enables `cacheComponents`.
- Fix: `route()` calls `await connection()` so every API route runs at request time. It must stay outside the try block.
- Status: Resolved
- Files: `src/server/http.ts`

## BigInt literals fail type-check
- Problem: TS2737 on `1n`.
- Cause: scaffold target was ES2017; a stale `tsconfig.tsbuildinfo` hid the fix.
- Fix: target ES2020; delete `tsconfig.tsbuildinfo` after changing the target.
- Status: Resolved
- Files: `tsconfig.json`

## Git "Filename too long" on Windows
- Problem: `git add` fails in deeply nested folders.
- Fix: `git config core.longpaths true`.
- Status: Resolved

## Public devnet RPC rate limits
- Problem: fetching full blocks or many balances from the public endpoint returns 429; faucets often refuse airdrops.
- Fix: keep RPC calls minimal; use a dedicated RPC provider or a funded test wallet for rehearsals.
- Status: Open (environmental)

## Invalid Elysium RPC URL crashed status checks
- Problem: malformed `ELYSIUM_RPC_URL` values threw while computing integration status.
- Fix: parse the URL defensively and report the HTTPS configuration requirement as a locked state.
- Status: Resolved
- Files: `src/server/elysium/config.ts`

## Dev server serves an old stylesheet
- Problem: edits to `src/app/globals.css` do not show up in `next dev`, even after a restart.
- Cause: stale Turbopack cache under `.next/dev` (seen 2026-10-13 after running `next build` while the dev server was up).
- Fix: `experimental.turbopackFileSystemCacheForDev: false` in `next.config.ts`. If styles still look stale, stop the dev server, delete `.next/dev`, and start it again.
- Status: Mitigated
