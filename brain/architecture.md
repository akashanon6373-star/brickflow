# Architecture — BrickFlow

## Engine (`src/engine`)
- `types.ts` — Block, Workspace (flat block map + positioned roots), ProgramEvent, Services, Receipt, Effect.
- `registry.ts` — 52 brick definitions. Shapes: event, statement, cap, value. Value types: number, string, boolean, any.
- `workspace.ts` — pure edit operations and `canConnect` (the snapping rules).
- `validate.ts` — errors block a run; warnings (loose bricks, no event) do not.
- `interpreter.ts` — `runProgram(ws, event, options)` → Receipt. Side effects are returned as `effects`; the caller persists them.
- `spec.ts` — compact program format for templates and AI output; `specToWorkspace` rejects warnings too.
- `templates.ts`, `project.ts`, `demo.ts` — 7 templates, JSON import/export, zero-config demo services.

## Server (`src/server`)
- `http.ts` — `route()`, `fail()`, body parsing, rate limit, `safeEqual`, `env()`.
- `ai.ts` — demo planner or Claude; one repair round; spec validated before it is returned.
- `market.ts`, `webhooks.ts` — live provider or labelled demo/simulated.
- `status.ts` — `integrationStatus()`, `serverServices()`, `nonceStore()`.
- `solana/config.ts` — cluster, mainnet lock, genesis-hash check of the RPC endpoint.
- `solana/intent.ts` — HMAC-sealed intent over the message hash; `verifySigned` (byte-identical, fully signed, 60 s, single use).
- `solana/tx.ts` — prepare transfers and Pump.fun `create_v2` launches (build + simulate), submit, status, verify-launch, airdrop, balance.
- `elysium/launch.ts` — reads Montra's live HYPE launch rows, prepares a registry-resolved launch, and verifies the reviewed transaction and receipt.
- Platform metadata routes upload token images and metadata to Pump.fun or Montra; browser-local Solana mint keys never leave the browser.
- `components/Immersive.tsx` is mounted by the root layout as the persistent Three.js backdrop; home-only chapter navigation and HUD are route-gated.
- `cloud/store.ts` — `CloudStore` interface + in-memory store; `cloud/supabase.ts` — Supabase store and nonce store.
- `cloud/runner.ts` — `tick()` (timer ≥ 60 s, volume crossings on live data only) and `runDeployment()`.
- `cloud/hooks.ts` — inbound webhook signature (`HMAC(secret, "timestamp.body")`).

## Data Flow
- Test run: workspace → validate → runProgram(event, demo services) → receipt.
- Money: prepare (server builds + simulates + seals) → person reviews → wallet signs → submit (verifySigned) → status → verify-launch.
- Launches: Solana uses Pump.fun on mainnet-beta; Elysium launches use Montra on chain 99901 with HYPE, live launch configuration, and a user-signed factory call.
- Cloud: GitHub Actions → `POST /api/cron/tick` → due triggers → runProgram(liveDataOnly) → runs, memory, approvals in Supabase.
