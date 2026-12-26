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

## Rate limit could be bypassed by rotating `x-forwarded-for`
- Problem: `clientIp()` read the left-most `x-forwarded-for` entry, which an attacker controls when a proxy is in front. Rotating that header gave a fresh bucket every request and voided every `rateLimit`.
- Fix: read the right-most entry (the trusted proxy appends the real client IP last); added a server-wide cap to the airdrop and to live outbound-webhook sends so IP rotation can't exhaust them.
- Status: Resolved
- Files: `src/server/http.ts`, `src/server/solana/tx.ts`, `src/server/webhooks.ts`

## Unauthenticated `/api/webhooks/send` could POST to any allowlisted host
- Problem: when `WEBHOOK_LIVE=true`, any visitor could send attacker-chosen text to any path on an allowlisted host — including a specific Discord/Slack webhook URL+token.
- Fix: added an optional exact-URL allowlist (`WEBHOOK_ALLOWED_URLS`) that overrides the host list when set, and a global per-minute send cap. Documented both in `.env.example` and the README.
- Status: Resolved
- Files: `src/server/webhooks.ts`, `.env.example`, `README.md`

## Missing security response headers and unthrottled recon endpoints
- Problem: no HSTS/CSP/nosniff/frame headers; `/api/status` and `/api/elysium/configs` had no rate limit, so the latter could amplify shared-RPC load and the former was an unthrottled recon surface.
- Fix: added `headers()` in `next.config.ts` (CSP without nonces, since `cacheComponents`/PPR is incompatible with them), and `rateLimit` on both routes.
- Status: Resolved
- Files: `next.config.ts`, `src/app/api/status/route.ts`, `src/app/api/elysium/configs/route.ts`

## `used_nonces` table grew without bound
- Problem: nonces were inserted with an expiry but never deleted, so the table grew forever on serverless.
- Fix: added `used_nonces_expiry_idx` in the schema and `withNoncePurge`, which prunes expired rows fire-and-forget at most once a minute via `purgeExpiredNonces`.
- Status: Resolved
- Files: `supabase/schema.sql`, `src/server/cloud/supabase.ts`, `src/server/status.ts`

## Dev server serves an old stylesheet
- Problem: edits to `src/app/globals.css` do not show up in `next dev`, even after a restart.
- Cause: stale Turbopack cache under `.next/dev` (seen 2026-10-13 after running `next build` while the dev server was up).
- Fix: `experimental.turbopackFileSystemCacheForDev: false` in `next.config.ts`. If styles still look stale, stop the dev server, delete `.next/dev`, and start it again.
- Status: Mitigated

## Launches ignored SOLANA_RPC_URL
- Problem: `prepareLaunch` requests `mainnet-beta` explicitly, and any explicit cluster used the rate-limited public endpoint even when a dedicated RPC was configured for it.
- Fix: `getSolanaConfig` uses `SOLANA_RPC_URL` whenever the requested cluster equals `SOLANA_CLUSTER`; other clusters still use their public endpoint.
- Status: Resolved
- Files: `src/server/solana/config.ts`

## Preloader stuck at 0% on localhost
- Problem: the page stays on "Loading bricks 0%" with no console error, though every script returns 200.
- Cause: a wedged `next dev` process. In dev, React only starts after the live-reload socket (`/_next/hmr`) answers, so nothing in `Immersive.tsx` runs, including its 6s fallback.
- Fix: restart the dev server. `.loader` also has a CSS-only failsafe that lifts it after 9s without JavaScript.
- Status: Mitigated
- Files: `src/app/globals.css`
