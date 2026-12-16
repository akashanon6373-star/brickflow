-- BrickFlow cloud schema. Run this once in the Supabase SQL editor.
-- Every table has row-level security: people can only see their own rows.
-- The cloud runner uses the service-role key (server only), which bypasses these policies.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  version integer not null default 1,
  workspace jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A deployment is a snapshot of a program that the scheduler runs without a browser open.
create table if not exists public.deployments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  workspace jsonb not null,
  version integer not null default 1,
  status text not null default 'active' check (status in ('active', 'paused')),
  webhook_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  transfer_limit_sol numeric not null default 0.05 check (transfer_limit_sol >= 0),
  preview_limit_usd numeric not null default 100 check (preview_limit_usd >= 0),
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.runs (
  id text primary key,
  deployment_id uuid not null references public.deployments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  outcome text not null,
  receipt jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.agent_memory (
  deployment_id uuid not null references public.deployments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  agent text not null,
  key text not null,
  value jsonb,
  updated_at timestamptz not null default now(),
  primary key (deployment_id, agent, key)
);

-- Transfers proposed by agents. Nothing moves until a person signs in their own wallet.
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  deployment_id uuid not null references public.deployments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  run_id text not null,
  to_address text not null,
  sol numeric not null check (sol > 0),
  memo text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'confirmed', 'failed')),
  signature text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Live buy/sell triggers create reviewable proposals; wallet-signed swap execution is not yet available.
create table if not exists public.trade_approvals (
  id uuid primary key default gen_random_uuid(),
  deployment_id uuid not null references public.deployments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  run_id text not null,
  block_id text not null,
  source_id text not null,
  chain text not null check (chain in ('solana', 'elysium')),
  side text not null check (side in ('buy', 'sell')),
  token text not null,
  amount_usd numeric not null check (amount_usd > 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected', 'failed')),
  tx_hash text,
  created_at timestamptz not null default now(),
  unique (deployment_id, block_id, source_id)
);

-- Single-use transaction nonces (replay protection). Server only: no policies, so only the service role can touch it.
-- Rows are inserted with a one-time expires_at; the app deletes expired rows on each submit
-- (see purgeExpiredNonces in src/server/cloud/supabase.ts). The index speeds up that purge
-- and stops the table from growing without bound between cleanups.
create table if not exists public.used_nonces (
  nonce text primary key,
  expires_at timestamptz not null
);

create index if not exists used_nonces_expiry_idx on public.used_nonces (expires_at);

create index if not exists deployments_active_idx on public.deployments (status) where status = 'active';
create index if not exists runs_deployment_idx on public.runs (deployment_id, created_at desc);
create index if not exists approvals_user_idx on public.approvals (user_id, status, created_at desc);

alter table public.projects enable row level security;
alter table public.deployments enable row level security;
alter table public.runs enable row level security;
alter table public.agent_memory enable row level security;
alter table public.approvals enable row level security;
alter table public.trade_approvals enable row level security;
alter table public.used_nonces enable row level security;

create policy "own projects" on public.projects
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own deployments" on public.deployments
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Runs and memory are written by the cloud runner; people can read their own and delete them.
create policy "read own runs" on public.runs for select using (user_id = auth.uid());
create policy "delete own runs" on public.runs for delete using (user_id = auth.uid());
create policy "read own memory" on public.agent_memory for select using (user_id = auth.uid());
create policy "delete own memory" on public.agent_memory for delete using (user_id = auth.uid());

-- Approvals are created by the runner. The owner can read them and record their decision.
create policy "read own approvals" on public.approvals for select using (user_id = auth.uid());
create policy "decide own approvals" on public.approvals
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "read own trade approvals" on public.trade_approvals;
create policy "read own trade approvals" on public.trade_approvals
  for select using (user_id = auth.uid());

create index if not exists trade_approvals_user_idx on public.trade_approvals (user_id, status, created_at desc);
