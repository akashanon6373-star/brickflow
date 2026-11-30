# Master Memory — BrickFlow
> Updated: 2026-10-13

## What This Project Does
Visual, snap-together studio for crypto automations and AI agents on Solana. Programs are stacks of typed
bricks, validated before they run, executed by a sandboxed interpreter that returns a receipt.
Built from `BrickFlow-PRD.pdf` (v1.0). This repo is a fresh build, not the original `Brikk` repo.

## Stack
- Frontend: Next.js 16 (App Router, `cacheComponents: true`), React 19, TypeScript, Tailwind v4, three.js, Space Grotesk + JetBrains Mono.
- Backend: Next.js route handlers under `src/app/api`, logic in `src/server`.
- Engine: `src/engine` — no Node or Next imports, runs in browser, server and tests.
- DB: Supabase (Postgres + auth + RLS), schema in `supabase/schema.sql`.
- Integrations: Solana web3.js + Pump.fun SDK, Montra on Elysium via viem, Anthropic SDK (`claude-opus-5-5`), DexScreener.
- Tests: Vitest (`tests/`), 35 passing.

## Critical Patterns (must follow)
- Workspace edits are pure functions returning a new workspace (`src/engine/workspace.ts`).
- Engine reaches the outside world only through injected `Services`.
- Every route handler is wrapped in `route()` from `src/server/http.ts`; throw with `fail(status, message)`.
- Unconfigured integrations fall back to a labelled demo/simulated mode; they never invent data.
- Money: agents only create proposals; server only broadcasts what `verifySigned` accepts.

## Key Decisions
See `decisions.md`.

## Known Issues / Watch Out
See `mistakes.md`. Rate limits and the in-memory nonce store are per server instance. `clientIp()` uses the right-most `x-forwarded-for` entry so header rotation can't bypass the per-IP limits; the airdrop and outbound-webhook sends also carry a small server-wide cap.

## Current State
- Working: engine, validator, interpreter, templates, import/export, cloud runner, Solana transfers, and platform-specific Pump.fun/Montra launch flows. Solana tx flows accept an optional user-picked cluster (devnet/testnet; mainnet still double-locked); the Solana launch card exposes the live Pump.fun `creatorFeeBps` option and the server's available networks; the Elysium card shows an honest fee-and-tax note instead of fake claim/tax buttons (the live Montra router has none — probed in `scripts/probe-montra-router.mjs`).
- Not verified live: Pump.fun mainnet creation and verification; Montra metadata upload, launch-row reads and Elysium transaction confirmation; Supabase store; Claude path of the AI Builder (no key).
- UI: dark immersive theme styled after hubtown.co.in (2026-10-13). Home is a scroll-driven three.js scene (`src/components/Immersive.tsx`): loose bricks build a tower as you scroll, with loader, viewport frame, chapter index and bottom bar. Pages: Home, /build, /templates, /bricks, /settings.
- Seen in a browser: home (desktop and 375px), /build including a prompt and a test run. Not looked at: /templates, /bricks, /settings in the dark theme.
- Not built: drag-and-snap editor, Monitor, Explore, projects list, browser e2e tests.

## Roadmap Snapshot
See `roadmap.md`.
