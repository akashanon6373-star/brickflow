# Master Memory — BrickFlow
> Updated: 2026-10-13

## What This Project Does
Visual, snap-together studio for crypto automations and AI agents on Solana. Programs are stacks of typed
bricks, validated before they run, executed by a sandboxed interpreter that returns a receipt.
Built from `BrickFlow-PRD.pdf` (v1.0). This repo is a fresh build, not the original `Brikk` repo.

## Stack
- Frontend: Next.js 16 (App Router, `cacheComponents: true`), React 19, TypeScript, Tailwind v4. UI not built yet.
- Backend: Next.js route handlers under `src/app/api`, logic in `src/server`.
- Engine: `src/engine` — no Node or Next imports, runs in browser, server and tests.
- DB: Supabase (Postgres + auth + RLS), schema in `supabase/schema.sql`.
- Integrations: Solana web3.js + SPL Token-2022, Anthropic SDK (`claude-opus-5-5`), DexScreener.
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
See `mistakes.md`. Rate limits and the in-memory nonce store are per server instance.

## Current State
- Working: engine, validator, interpreter, templates, import/export, all API routes, cloud runner, Solana prepare (simulated on devnet).
- Not verified live: Solana submit and verify-launch (devnet faucet was rate limited on 2026-10-13); Supabase store; Claude path of the AI Builder (no key).
- Not built: all pages and the visual editor, wallet connection UI, zustand stores, browser e2e tests.

## Roadmap Snapshot
See `roadmap.md`.
