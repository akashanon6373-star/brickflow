# Master Memory — BrickFlow
> Updated: 2026-11-07

## What This Project Does
Visual, snap-together studio for crypto automations and AI agents, with Solana and Elysium launch support. Programs are stacks of typed
bricks, validated before they run, executed by a sandboxed interpreter that returns a receipt.
Built from `BrickFlow-PRD.pdf` (v1.0). This repo is a fresh build, not the original `Brikk` repo.

## Stack
- Frontend: Next.js 16 (App Router, `cacheComponents: true`), React 19, TypeScript, Tailwind v4, three.js, Space Grotesk + JetBrains Mono.
- Backend: Next.js route handlers under `src/app/api`, logic in `src/server`.
- Engine: `src/engine` — no Node or Next imports, runs in browser, server and tests.
- Tracker domain: `src/lib/tracker` — pure, no Node/Next imports, runs in browser/server/tests; `isolatedModules` on, so type-only names use `import type`.
- DB: Supabase (Postgres + auth + RLS), schema in `supabase/schema.sql`.
- Integrations: Solana web3.js + Pump.fun SDK, Montra on Elysium via viem, Groq (preferred) or Anthropic Claude, DexScreener.
- Tests: Vitest (`tests/`), 92 passing (incl. 32 in `tests/tracker.test.ts`).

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
- Dev profit tracker (Phase 0 vertical slice): `src/lib/tracker` money domain (decimal-safe accounting, 5-category fee classifier, bounded 50-wallet/2-hop network graph, versioned program-id config, evidence-based generic + pump.fun adapters, registry) and `POST /api/tokens/analyze` (`src/server/tracker/analyze.ts`, returns `simulated:true`/`existence.unverified`). No live Helius fetch, no BullMQ, no Neon/Drizzle, no Excel yet — those are Phases 1–4, documented in `docs/tracker/`. The slice is real and tested but operates on caller-supplied observed metadata, not live on-chain reads.
- Working: engine, validator, interpreter, templates, import/export, cloud runner, Solana transfers, and platform-specific Pump.fun/Montra launch flows. Cloud buy/sell triggers poll Pump on Solana and Montra on Elysium, baseline existing history, and persist deduplicated pending proposals; trade quoting and wallet-signed execution are not available yet. Solana transfers and airdrops support configured clusters; Pump.fun launches are pinned to mainnet-beta. The Solana launch card exposes the live Pump.fun `creatorFeeBps` option; the Elysium card shows an honest fee-and-tax note instead of fake claim/tax buttons (the live Montra router has none — probed in `scripts/probe-montra-router.mjs`).
- Not verified live: Pump.fun mainnet creation and verification; Montra metadata upload, launch-row reads and Elysium transaction confirmation; Supabase store; Claude path of the AI Builder (no key).
- UI: dark immersive theme styled after hubtown.co.in (2026-10-13). A persistent scroll-driven three.js scene (`src/components/Immersive.tsx`) forms the site backdrop; home adds its loader, viewport frame, chapter index and bottom bar. Pages: Home, /build, /templates, /bricks, /settings.
- Seen in a browser: home (desktop and 375px), /build including a prompt and a test run. Not looked at: /templates, /bricks, /settings in the dark theme.
- Not built: drag-and-snap editor, Monitor, Explore, projects list, browser e2e tests.

## Roadmap Snapshot
See `roadmap.md`.
