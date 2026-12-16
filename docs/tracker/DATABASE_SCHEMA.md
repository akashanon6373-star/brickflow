# Solana Dev Profit Tracker — Database Schema

> **Status: design for Phase 3.** No tracker tables exist in
> `supabase/schema.sql` yet. This document is the contract the persistence
> layer will implement with Neon PostgreSQL + Drizzle. Money columns are
> `NUMERIC` (never float); raw on-chain amounts are `BIGINT` / `TEXT`.
> The repo's existing schema uses row-level security; these tables follow the
> same pattern scoped to the owning user.

## Identity & configuration

- `tracker_projects` — one row per tracked token. `id`, `user_id`, `token_mint`,
  `launch_platform`, `creator_wallet`, `creation_signature`,
  `detection_confidence`, `decimals`, `created_at`.
- `tracker_commission_settings` — per project. `project_id`,
  `commission_percent INT (0..100)`, `method TEXT ('GROSS'|'NET')`.
- `tracker_wallets` — the network. `project_id`, `wallet`, `role`,
  `label`, `evidence`, `manual BOOLEAN`, `excluded BOOLEAN`,
  `added_at_ms`. Manual wallets bypass the 50-auto-discovery cap.
- `tracker_relationships` — `project_id`, `source_wallet`, `target_wallet`,
  `type`, `evidence_signatures TEXT[]`, `confidence`, `verified_by_user`.

## Evidence & transactions

- `tracker_transactions` — the raw store. `project_id`, `signature`,
  `slot`, `timestamp_ms`, `program_ids TEXT[]`, `raw_base64`,
  `ingested_at`. **Stored independently of any classification** so a
  mis-classification can be recomputed later.
- `tracker_financial_events` — one row per source→recipient movement.
  `project_id`, `signature`, `source_wallet`, `recipient_wallet`,
  `asset_mint`, `raw_amount BIGINT`, `decimal_amount NUMERIC(38,9)`,
  `usd_value NUMERIC(38,9) NULL`, `program_id`, `instruction_tag`,
  `classification`, `evidence_type`, `confidence`, `decoder_version`,
  `unique (signature, event_ordinal)`.
- `tracker_pricing` — optional valuations. `asset_mint`, `price_source`,
  `usd NUMERIC(38,9)`, `captured_at`. A missing row means *no valuation*,
  never zero.

## Accounting

- `tracker_ledger_entries` — editable manual accounting. `project_id`,
  `field`, `amount NUMERIC(38,9)`, `note`, `edited_at`,
  `edited_by`. Personal vs project expense fields map to the
  `ProjectLedger` in `src/lib/tracker/types.ts`.
- `tracker_audit_log` — every financial edit. `project_id`, `actor`,
  `action`, `before`, `after`, `at`. Required by the spec for financial
  edits.

## Scans & webhooks

- `tracker_scan_checkpoints` — checkpointed backfill state. `project_id`,
  `wallet`, `last_slot`, `last_signature`, `status
  ('incomplete'|'complete')`. **A partial scan is never marked complete.**
- `tracker_webhook_inbox` — dedup + reconciliation. `signature`,
  `received_at`, `processed BOOLEAN`, `source`. Webhooks never replace
  checkpointed scans.

## Indexes & constraints

- `(project_id, signature, event_ordinal)` unique on `tracker_financial_events`.
- `(project_id, wallet)` unique on `tracker_wallets`.
- `tracker_transactions.signature` unique per project.
- Every table carries `user_id` and an RLS policy on it.
