# Solana Dev Profit Tracker — API Reference

> **Scope: current (Phase 0).** These are the endpoints that exist today and
> what they honestly return. Later phases add scan, webhook, export, and
> network endpoints; they are listed at the bottom as *planned*.

## `POST /api/tokens/analyze`

Identify a token and return an evidence-labelled profile.

**Request body**

```jsonc
{
  "mint": "So1111...",            // required, base58 public key
  "tokenProgram": "spl",          // optional: "spl" | "token2022" | "unknown"
  "poolProgram": "675k...",      // optional: observed pool/bonding-curve program
  "creationSigner": "Creator...",// optional: signer of the mint-creation tx
  "decimals": 6                    // optional: integer 0..9, default 0
}
```

**Response**

```jsonc
{
  "profile": {
    "mint": "So1111...",
    "symbol": "",                 // from a live metadata source; empty until wired
    "decimals": 6,
    "tokenProgram": "spl",
    "creator": { "wallet": "...", "evidence": "...", "confidence": "derived" },
    "creationSignature": null,
    "creationTimestampMs": null,
    "launchPlatform": "pumpfun",  // "unknown" when no adapter matched
    "detectionConfidence": "unknown", // "unknown" without a live existence probe
    "supportedAdapters": ["pumpfun"],
    "feeRecipients": []
  },
  "existence": {
    "confirmed": false,
    "unverified": true,          // true = no chain connection, not "it exists"
    "dataLength": null,
    "reason": "no chain connection configured; existence unverified"
  },
  "decoderVersion": "2026-09-01",
  "simulated": true              // true = results derived from supplied input only
}
```

**Errors:** `400` invalid mint / wrong field type / decimals out of range;
`429` rate-limited (30 requests / minute / IP).

**Honesty contract:** when no live source is configured the response is built
entirely from the request's observed fields. `simulated` and
`existence.unverified` are the flags a client MUST surface — never hide the
unverified state behind a confident-looking payload.

---

## Planned endpoints (documented, not yet implemented)

- `POST /api/tokens/:mint/scan` — checkpointed Helius backfill.
- `POST /api/webhooks/helius` — signed inbound webhook; dedup + reconcile.
- `GET  /api/projects/:id/ledger` — computed + editable accounting.
- `GET  /api/projects/:id/export` — Excel workbook (13 sheets, formulas, no secrets).
- `GET  /api/projects/:id/network` — wallet relationship graph.
- `PUT  /api/projects/:id/ledger` — manual accounting edits (audit-logged).

Each will follow the same rules as the live route: rate-limited, inputs
validated, server-side keys only, and unverified data flagged.
