# BrickFlow

A visual, snap-together studio for building, testing and running crypto automations and AI agents across Solana and Elysium.
This repository currently contains the **engine and backend**. The visual editor and pages are not built yet.

## What is here

| Area | Location | Notes |
|---|---|---|
| Brick registry (52 bricks, 6 categories) | `src/engine/registry.ts` | Typed fields, sockets and slots |
| Workspace operations | `src/engine/workspace.ts` | Pure functions: add, snap, detach, extract, delete, duplicate |
| Validator | `src/engine/validate.ts` | Missing values, loose bricks, type checks, nesting, cycles |
| Interpreter and receipts | `src/engine/interpreter.ts` | Step budget, timeout, cancel, bounded loops and waits |
| Program specs, templates, projects | `src/engine/spec.ts`, `templates.ts`, `project.ts` | 7 templates; versioned JSON import/export |
| AI Builder | `src/server/ai.ts` | Groq (preferred), Anthropic Claude, or a labelled demo planner without a key |
| Market data, webhooks | `src/server/market.ts`, `webhooks.ts` | Demo/simulated unless configured |
| Solana | `src/server/solana/` | Network lock, sealed intents, transfer and Token-2022 launch, on-chain verification |
| Elysium | `src/server/elysium/` | Montra token launches with live HYPE configurations and on-chain verification |
| Cloud runner | `src/server/cloud/` | Timer, volume, Solana/Pump and Elysium/Montra trade triggers (polled every 5 minutes); pending approvals |
| Database | `supabase/schema.sql` | Tables with row-level security |
| Dev profit tracker | `src/lib/tracker/`, `src/server/tracker/` | Read-only Solana revenue intelligence: token identification, evidence-based creator/fee discovery, bounded wallet-graph, decimal-safe accounting, protocol adapters. Vertical slice (Phase 0) — labelled `simulated`, no live fetch yet. Docs in `docs/tracker/`. |

## API

| Route | Purpose |
|---|---|
| `GET /api/status` | State of every integration: working, demo or not configured |
| `POST /api/ai/build` `{prompt}` | Returns a validated program spec |
| `POST /api/ai/text` `{prompt}` | Short AI text |
| `GET /api/market/tokens[?symbol=]` | Token stats; `demo: true` means DEMO DATA |
| `POST /api/webhooks/send` `{url, body}` | Outbound webhook (simulated unless `WEBHOOK_LIVE=true` and the host/URL is allowlisted) |
| `GET /api/solana/wallet[?address=]` | RPC health, or a wallet balance |
| `POST /api/solana/wallet` `{address}` | Test SOL airdrop (refused on mainnet) |
| `POST /api/solana/prepare` | Builds and simulates a `transfer` or `launch`; returns a review, the transaction and a sealed intent |
| `POST /api/solana/submit` `{signedTransaction, intent}` | Broadcasts only if byte-identical to what was reviewed |
| `GET /api/solana/status?signature=` | Confirmation state |
| `POST /api/solana/verify-launch` `{signature, intent}` | Reads the mint back from the chain and checks it |
| `GET /api/trade-approvals` | Lists the signed-in user's pending and past trade proposals |
| `POST /api/trade-approvals/reject` `{id}` | Rejects a pending trade proposal |
| `POST /api/cron/tick` | Scheduler pass (needs `Authorization: Bearer CRON_SECRET`) |
| `POST /api/hooks/{deploymentId}` | Signed inbound webhook for a deployed agent |

## Run it

```bash
npm install
```

```bash
npm run dev
```

With no configuration the app runs in local/demo mode. Copy `.env.example` to `.env.local` to switch integrations on.
For Pump trade-trigger USD thresholds, configure live DexScreener data and include the wrapped-SOL mint as `SOL` in `MARKET_TOKENS`.

## Check it

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build
```

To rehearse a real launch and transfer on a test network, start the server with `SOLANA_CLUSTER=devnet` and
`TX_INTENT_SECRET` set, then run `node scripts/rehearse.mjs http://localhost:3000`. It uses a throwaway keypair in
place of a wallet and refuses to run against mainnet.

## Safety rules

- No seed phrase or private key is ever requested, stored or transmitted. Signing happens only in the user's wallet.
- Agents can only propose transfers and trades. Buy/sell triggers create reviewable proposals, but trade quotes and wallet-signed execution are not available yet.
- A launch or transfer is done only after on-chain confirmation, and launches are read back and checked.
- Prices, volume, liquidity, holders and confirmations are never invented. Demo data is always labelled.

BrickFlow is not affiliated with the LEGO Group and gives no financial, investment or legal advice.
