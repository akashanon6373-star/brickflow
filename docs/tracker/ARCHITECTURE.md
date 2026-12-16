# Solana Dev Profit Tracker — Architecture

## Layering

```
src/app/api/tokens/analyze/route.ts      HTTP boundary (rate-limit + Zod-ish validation)
        |
src/server/tracker/analyze.ts           Server service: builds the TokenProfile
        |                                from OBSERVED metadata; no live fetch yet
        |
src/lib/tracker/*                       Pure domain, runs in browser, server, tests
        |   decimal.ts                   fixed-point money, no floats
        |   types.ts                     domain models (no float money fields)
        |   accounting.ts                GROSS/NET commission engine
        |   creator-fee.ts             5-category fee classifier
        |   network.ts                 bounded wallet-graph discovery
        |   validation.ts              base58 check + injected MintProbe
        |   program-ids.ts             versioned program-id config
        |   adapters/                   SolanaProgramAdapter + generic + pump.fun
                |
                +-- registry.ts        adapter selection by observed program id
```

The domain layer (`src/lib/tracker`) has **no Node/Next imports** — it is pure
TypeScript that must survive `isolatedModules`, so type-only declarations use
`import type`. That lets the same code run in the browser, the server, and
Vitest without a chain dependency.

## Adapter contract (`SolanaProgramAdapter`)

Every protocol adapter implements the same interface so the service can
identify a token, discover fee configuration, and classify revenue without
knowing the protocol:

- `supportedProgramIds` — read from `program-ids.ts`, never hardcoded in a
  decoder.
- `detect(mint, meta)` — **evidence-based**: returns true only when an
  observed `poolProgram`/`tokenProgram` matches. It never guesses a platform
  from a symbol or a pool account.
- `discoverCreator` / `discoverFeeRecipients` — return evidence-backed
  candidates with a `confidence`; the generic adapter returns `[]` rather than
  guess.
- `classifyRevenue(event)` — returns a `{ classification, evidence }` pair, or
  `null` to hand off to the next adapter / the fee engine.

The registry (`adapters/registry.ts`) orders protocol adapters most-specific
first and keeps the generic adapter as the guaranteed fallback. A program id
maps to at most one adapter; unknown programs resolve to generic, which stores
the raw event and classifies `UNKNOWN`.

## The "never fabricate" rule in code

- `TokenMeta.poolProgram` and `.tokenProgram` are *observed* facts. An adapter
  asserts a platform only from those.
- `pumpfun.discoverFeeRecipients` returns `[]` until a verified on-chain fee
  config decode exists (Phase 2). It will not invent fee figures.
- `validation.assertMintExists(mint, probe)` returns `unverified: true` when no
  probe is supplied. It never assumes an account exists.
- The API route returns `simulated: true` and `existence.unverified` until a
  live source is wired. The UI can surface these flags honestly.

## Money invariants

All money is `Money` (bigint fixed-point, scale 10^9). The accounting engine
enforces:

- GROSS: `commission = eligible gross × pct`.
- NET: `commission = max(0, gross − expenses) × pct`.
- Personal expenses and withdrawals never enter the commission base.
- `available = commission + customIncome − personalExpenses − withdrawals`.
- Actual received commission is tracked separately from the computed share.

## Honesty about the current state

Phase 0 is a **tested vertical slice of the money domain**, not a finished
system. Live Helius reads, BullMQ workers, Neon/Drizzle persistence, and the
protocol decode layers are documented phases, not implemented. No phase is
presented as complete when it is not.
