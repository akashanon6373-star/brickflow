# Solana Dev Profit Tracker — Security

## Threat model in one line

This is a **read-only analytics and accounting tool**. It must be able to be
compromised in a way that loses nothing more than: the user's own analytics
data, and (worst case) an API-key billing line. It must never be able to
spend, sign, or move funds, and it must never leak wallet private keys.

## Hard rules

| Rule | Where it is enforced |
|---|---|
| No wallet private-key storage | The tracker has no key material at all. `solana/intent.ts` signs reviewed transactions with a person's wallet — the tracker only *reads* outcomes. |
| No automatic transaction signing | The tracker builds and inspects; a human signs. |
| No automatic withdrawal execution | Same — monitoring only. |
| Server-side Helius key | `HELIUS_API_KEY` (Phase 1) lives in server env, never a `NEXT_PUBLIC_*` var. |
| No secrets in exports | Excel export excludes keys, tokens, and service-role credentials. |
| Validate public inputs | Every route validates with the `requireString`/`optionalUnion`/`clamp*` helpers in `http.ts` + `route.ts`; no user string reaches a decode. |
| Rate-limit expensive scans | `rateLimit(request, name, limit)` per IP + name; analyze is 30/min. |
| Webhook auth + dedup | Signed (`HMAC`), deduped, and reconciled against checkpointed scans; a partial scan is never marked complete and webhooks never replace a scan. |
| SSRF prevention | No user-controlled URL in a server fetch; RPC/webhook targets come from allowlisted config, not the request body. |
| Audit log for financial edits | `tracker_audit_log` (Phase 3) records before/after for every manual accounting change. |
| No float money | `decimal.ts` is bigint fixed-point; finance never touches JS floats. |

## The "no fabrication" security surface

A fabricated creator wallet or fee figure is a security *and* correctness
failure: it can misdirect a user's accounting and their attention. The code
therefore fails closed:

- `assertMintExists` returns `unverified` (never assumed-exists) without a probe.
- `pumpfun.discoverFeeRecipients` returns `[]` until a verified on-chain config
  decode exists (Phase 2).
- Unsupported programs store the raw transaction and classify `UNKNOWN`.
- The API surfaces `simulated` / `existence.unverified` so a client cannot be
  fooled into thinking a figure is confirmed.

## Environment keys (see `.env.example`)

- `HELIUS_API_KEY` — **server only**, added in Phase 1. When present the
  tracker's live data layer activates; when absent, Phase-0 behaviour
  (labelled simulated) is the fallback.
- `SOLANA_RPC_URL`, `SOLANA_CLUSTER` — reused from the existing Solana config;
  the tracker's `MintProbe` will reuse `getConnection` from
  `src/server/solana/config.ts` rather than opening a new RPC path.

## What is *not* in scope (by design)

- Private-key custody, signing, and execution — see the hard rules.
- Presenting unverified on-chain figures as confirmed.
