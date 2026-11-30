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

## UI styling
When: any new page or component.
How: use the classes in `src/app/globals.css` (`.card`, `.btn`, `.btn-primary`, `.pill`, `.tag`, `.field`, `.display`, `.h2`, `.eyebrow`, `.lede`, `.wrap`, `.dots`) plus Tailwind utilities for layout. Dark theme: pale periwinkle (`--ink`) on navy (`--paper`), 1px `--rule` borders (`border-rule`), cut-corner buttons, mono uppercase labels (`.eyebrow`). Text on bright fills uses `--on-bright`.
Don't: add new colours or shadow styles per page.

## Rendering bricks
When: showing a program.
How: `<Program ws={...} status={...} />` from `src/components/Bricks.tsx`. For static previews build the workspace with `previewWorkspace(spec)` (stable ids, safe on the server). Brick wording lives in `src/components/brickText.ts`.
Don't: call `specToWorkspace` with random ids in a server component.

## 3D scene
When: changing the home backdrop.
How: everything lives in `Immersive.tsx`; three.js is loaded with a dynamic import inside the effect, bricks are one InstancedMesh, and scroll progress drives both the build and the camera. Dispose everything in the cleanup.
Don't: import three at module top level (it would land in every page bundle), or leave the loader up if WebGL fails.

## Responsive layout
When: any layout change.
How: check at 375px, 768px and desktop. Phone and tablet rules live at the end of `globals.css` (`max-width: 1023px`, `767px`, `639px`, and `pointer: coarse` for tap targets). `--header-h` must match the header height (two rows below 768px) because the first home chapter subtracts it.
Don't: put content at the very bottom of a home chapter; the fixed bottom bar covers the last ~50px.
