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

## UI styling
When: any new page or component.
How: use the classes in `src/app/globals.css` (`.card`, `.btn`, `.btn-primary`, `.pill`, `.tag`, `.field`, `.display`, `.h2`, `.eyebrow`, `.lede`, `.wrap`, `.dots`) plus Tailwind utilities for layout. Ink outline 2.4px, radius 14px, hard 4px shadow, amber accent.
Don't: add new colours or shadow styles per page.

## Rendering bricks
When: showing a program.
How: `<Program ws={...} status={...} />` from `src/components/Bricks.tsx`. For static previews build the workspace with `previewWorkspace(spec)` (stable ids, safe on the server). Brick wording lives in `src/components/brickText.ts`.
Don't: call `specToWorkspace` with random ids in a server component.
