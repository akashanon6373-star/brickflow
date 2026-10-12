# Roadmap — BrickFlow

## Next
- Run `scripts/rehearse.mjs` on devnet with a funded wallet to verify submit and verify-launch end to end.
- Apply `supabase/schema.sql` and test the cloud runner against a real project.
- Frontend: drag-and-snap editing on /build (workspace store with undo/redo), then Launch, Monitor, Explore and Projects.
- Wallet Standard connection and the review → sign → verify UI for Launch and approvals.

## Later
- Shared rate limiting (e.g. Upstash Redis).
- Buy/sell/holder triggers in the cloud via a chain data provider (Helius).
- Swaps through a provider using the same review → sign → verify flow.
- Browser and wallet end-to-end test suites.

## PRD items not yet covered by this repo
- Pages still missing: Studio editing, Explore, Projects, Monitor, Launch. (Home, builder, Templates, brick reference and Settings exist.)
- Custom saved blocks, minimap, tidy layout (editor features).
- Deploy 24/7 UI (the table and runner exist; the client inserts the deployment row under RLS).
