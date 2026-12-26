# Approved Patterns — BrickFlow

## Adding a brick
When: a new brick type is needed.
How: add one `brick(...)` entry in `src/engine/registry.ts`, then one `case` in `compute` (value bricks) or `execute`
(statement bricks) in `src/engine/interpreter.ts`. Update the count in `tests/engine.test.ts`.
Don't: give a brick direct access to fetch, env or storage — add a method to `Services` instead.

## Route handlers
When: any new API route.
How:
```ts
export const POST = route(async (request) => {
  rateLimit(request, "name", 15);
  const body = await readJson(request);
  return doWork(requireString(body, "field"));
});
```
Don't: export `dynamic` (incompatible with `cacheComponents`), or return bare 500s.

## Honest fallbacks
When: an integration is not configured.
How: return a result flagged `demo: true` or `simulated: true`, and report it in `integrationStatus()`.
Don't: substitute plausible numbers on a provider failure — throw, so the brick fails with a clear message.

## Side effects from programs
When: a brick does something visible (post, alert, proposal).
How: push an `Effect` onto the receipt; the caller (browser store or cloud runner) persists it.
Don't: write to a database or move funds from inside the interpreter.

## Token launch integrations
When: preparing or verifying a token launch.
How: upload metadata through the selected platform; build and simulate its official launch transaction server-side; seal the exact reviewed transaction; have the wallet sign it. For Pump.fun, generate and retain the mint keypair only in the browser and support only mainnet-beta. For Elysium, resolve Montra's live HYPE launch configuration and verify the submitted transaction and receipt.
Don't: deploy a custom token contract, send browser-generated secrets to the server, or claim a launch succeeded before platform verification.

## Rate limiting
When: any public endpoint that can amplify load (RPC reads, airdrops, outbound sends) or is
unauthenticated.
How: `rateLimit(request, "name", N)` per IP. `clientIp()` reads the right-most
`x-forwarded-for` entry (the first is attacker-rotatable). Where the abuse is per-deployment
rather than per-client, also keep a small server-wide cap (see the airdrop cap in `solana/tx.ts`
and the global cap in `webhooks.ts`).
Don't: index `x-forwarded-for` at 0, or trust the left-most entry behind any proxy.

## Outbound webhook strict allowlist
When: `WEBHOOK_LIVE` is set and callers may choose the destination.
How: `WEBHOOK_ALLOWED_URLS` (exact full https URLs) overrides the host-level `WEBHOOK_ALLOWLIST`
when non-empty; a global per-minute send cap is enforced in `outboundWebhooks.send`.
Don't: let a caller pick an arbitrary path on an allowlisted host; that exposes the
specific Discord/Slack webhook token.

## Security response headers
When: any deployment behind HTTPS.
How: `next.config.ts` sets `headers()` once with HSTS, `nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy`, `Permissions-Policy`, and a CSP that blocks `object-src` and frames
(`frame-ancestors 'none'`). Scripts/styles keep `'unsafe-inline'` because PPR hydration
needs it and the project's `cacheComponents` is incompatible with per-request nonces.
Don't: add a nonce-based CSP via `proxy.ts` — it breaks `cacheComponents` partial prerendering.

## DB table hygiene
When: a table grows one row per transaction (e.g. `used_nonces`).
How: give it an expiry index (`used_nonces_expiry_idx`) and prune opportunistically —
`withNoncePurge` in `cloud/supabase.ts` fires `purgeExpiredNonces()` at most once a minute,
fire-and-forget, so a prune failure never blocks a submit.
Don't: make pruning block the hot path.

## UI styling
When: any new page or component.
How: use the classes in `src/app/globals.css` (`.card`, `.btn`, `.btn-primary`, `.pill`, `.tag`, `.field`, `.display`, `.h2`, `.eyebrow`, `.lede`, `.wrap`, `.dots`) plus Tailwind utilities for layout. Dark theme: pale periwinkle (`--ink`) on navy (`--paper`), 1px `--rule` borders (`border-rule`), cut-corner buttons, mono uppercase labels (`.eyebrow`). Text on bright fills uses `--on-bright`.
Don't: add new colours or shadow styles per page.

## Rendering bricks
When: showing a program.
How: `<Program ws={...} status={...} />` from `src/components/Bricks.tsx`. For static previews build the workspace with `previewWorkspace(spec)` (stable ids, safe on the server). Brick wording lives in `src/components/brickText.ts`.
Don't: call `specToWorkspace` with random ids in a server component.

## 3D scene
When: changing the site backdrop.
How: `Immersive.tsx` is mounted from the root layout; three.js is loaded with a dynamic import inside the effect, bricks are one InstancedMesh, and scroll progress takes the tower apart (whole at the top of the page, open by `SPREAD_END`) to reveal the Solana mark from `solanaLogo.ts`. The camera always aims at `CENTRE_Y` so the tower stays centred. Home-only navigation and overlays are hidden on other routes. Keep page surfaces translucent so the scene remains visible. Dispose everything in the cleanup.
Don't: import three at module top level (it would land in every page bundle), or leave the loader up if WebGL fails.

## Cluster-aware tx flows
When: a user may pick which Solana network to target (transfer, airdrop, launch).
How: `resolveCluster(requested)` in `solana/config.ts` resolves an optional user-picked cluster
through the same lock rules as the configured default (mainnet still needs
`SOLANA_ALLOW_MAINNET=true`), then `getConnection` re-proves the RPC is that network via
genesis hash. `prepareTransfer` and `airdrop` accept an optional `cluster`; `prepareLaunch`
always resolves mainnet-beta because Pump.fun only deploys there. `/api/solana/wallet` reports
the server's unlocked clusters for network-aware clients, while the public Pump.fun launch UI
only displays mainnet-beta.
Don't: add a devnet/testnet picker to a launch button — launches are chain-fixed; dev/test
networks apply to transfers and airdrops.

## Live trade trigger baselines
When: polling a chain or platform for a newly deployed buy/sell trigger.
How: establish and persist the provider cursor on the first poll without firing historical trades; preserve provider cursors across scheduler runs and use stable source IDs for approval deduplication. Never treat unsupported quote assets or demo prices as live USD amounts.
Don't: trigger a new deployment from a token's existing trade history or advance a cursor after a provider failure.

## Only surface what the chain really supports
When: a request asks for a feature on an external platform (cashback, tax, fees, claim).
How: probe the live contract bytecode for its real selectors before building UI (see
`scripts/probe-montra-router.mjs`), and check the SDK deprecations. Pump.fun `cashback`
coins are deprecated and rejected on-chain (6082) — do not expose a toggle. The live
`create_v2` options that DO work are `creatorFeeBps` and `holderReward`. The Montra router
is a Uniswap-v4 pool router with no user-side claim/tax functions; per-token fees are the
launch-row fee tiers, sealed at launch.
Don't: ship buttons that call functions that don't exist on-chain — they revert, and on
real-money flows that's dangerous.

## Launch network switcher
When: choosing between Solana (Pump.fun) and Elysium (Montra) on /launch.
How: the selected card shows a lime "Selected" badge and a filled bullet before the name; each card lists
its options as small pills — Pump.fun's fixed terms statically, Montra's live HYPE rows from
`/api/elysium/configs` (first three rows + fee, "paused" or "unavailable" states shown honestly).
Don't: invent Montra rows client-side; the pills come only from the live configs endpoint.

## Responsive layout
When: any layout change.
How: check at 375px, 768px and desktop. Phone and tablet rules live at the end of `globals.css` (`max-width: 1023px`, `767px`, `639px`, and `pointer: coarse` for tap targets). `--header-h` must match the header height because the first home chapter subtracts it.
On phones, `SiteHeader` uses a native `<details>` hamburger menu; keep the compact single-row height reflected in `--header-h`.
Don't: put content at the very bottom of a home chapter; the fixed bottom bar covers the last ~50px.

## Public token links
When: displaying the BrickFlow contract address or official social links.
How: import `TOKEN_ADDRESS`, `TOKEN_URL`, and `X_URL` from `src/lib/token.ts` so the home promo and shared footer stay consistent.
Don't: duplicate these public link values in individual components.
