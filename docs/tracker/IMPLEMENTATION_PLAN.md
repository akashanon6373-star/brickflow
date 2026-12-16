# Solana Dev Profit Tracker — Implementation Plan

## What this document is

A phase plan for the revenue-intelligence feature. It records **what is built,
what is honest-stubbed, and what is still ahead**, so no one mistakes the
current vertical slice for a finished system. The tracker is a **read-only
analytics and accounting tool**: it never signs, withdraws, or stores wallet
private keys.

## Guiding constraints (from the spec)

- Never claim every token's developer income is automatically identifiable.
- No invented creators, fee recipients, or revenue — every financial event
  carries transaction-level evidence.
- Do not assume mint authority = creator, or fee recipient = creator.
- Decimal-safe (bigint fixed-point) money; no floating point on finance.
- Protocol/LP fees are not creator revenue unless explicitly routed to a
  tracked wallet; internal transfers are never counted twice.
- Unsupported programs: store the raw transaction, classify `UNKNOWN`.

## Phases

### Phase 0 — Vertical slice (DONE, tested)

The money-critical domain, wired into the repo so `typecheck`/`lint`/`vitest`
pass. No live chain calls; everything that is unobserved is flagged `unknown`
or `simulated`, never fabricated.

| File | Responsibility |
|---|---|
| `src/lib/tracker/decimal.ts` | Fixed-point Money (scale 10^9), percent math |
| `src/lib/tracker/types.ts` | Domain types; no float money fields |
| `src/lib/tracker/accounting.ts` | GROSS/NET commission, personal separation |
| `src/lib/tracker/creator-fee.ts` | 5 fee categories + classification labels |
| `src/lib/tracker/network.ts` | Bounded wallet-graph discovery (50 wallets, 2 hops) |
| `src/lib/tracker/program-ids.ts` | Versioned program-id config |
| `src/lib/tracker/validation.ts` | base58 mint validation + injected existence probe |
| `src/lib/tracker/adapters/*` | `SolanaProgramAdapter` interface, generic + pump.fun, registry |
| `src/server/tracker/analyze.ts` | Honest server analyze service (no live fetch yet) |
| `src/app/api/tokens/analyze/route.ts` | `POST /api/tokens/analyze` (rate-limited, validated) |
| `tests/tracker.test.ts` | 32 unit tests over the domain |

**Honest status of Phase 0:** the classify/account/discover logic is real and
tested, but it operates on *caller-supplied observed metadata*, not on live
on-chain reads. The API returns `simulated: true` and `existence.unverified`
until a live source is wired. That is deliberate — see `SECURITY.md`.

### Phase 1 — Helius data layer (NOT STARTED)

- Parsed token-transfer events and Parsed Accounts via a Helius client,
  keyed server-side. Inspect the current Helius docs before wiring; do not
  assume response shapes.
- `MintProbe` implementation that reads mint account + decimals for real.
- Checkpointed backfill scans (idempotent, resumable, never marked complete
  on a partial run) + webhook dedup/reconciliation.
- A persistent BullMQ worker for continuous monitoring.

### Phase 2 — Protocol decode layers (NOT STARTED)

- Verified IDL / instruction-discriminator decoders for Pump.fun, PumpSwap,
  Raydium, Meteora, Orca. Each must be re-verified against official current
  docs before revenue figures are trusted (see `PROGRAM_CONFIG_VERSION`).
- Until then, fee figures stay empty and unsupported programs classify
  `UNKNOWN` with the raw transaction stored.

### Phase 3 — Persistence (NOT STARTED)

- Neon PostgreSQL + Drizzle, matching `DATABASE_SCHEMA.md` (~22 tables).
- Idempotent inserts keyed on signature + event id; audit log for financial
  edits.

### Phase 4 — Excel export + UI (NOT STARTED)

- ExcelJS workbook with 13 sheets, spreadsheet formulas for totals, editable
  manual-accounting fields. No secrets or private keys in exports.
- Dark-financial dashboard and per-project pages.

## Per-phase definition of done

1. Implement. 2. `npm run typecheck`. 3. `npm run lint`. 4. `npm test`.
5. Fix all errors. 6. Update these docs + `brain/` files. 7. Report completed
work and remaining issues.
