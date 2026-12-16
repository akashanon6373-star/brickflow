import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Value, Workspace } from "@/engine/types";
import { env } from "../http";
import type { NonceStore } from "../solana/intent";
import type { CloudStore, Deployment, TradeApproval, TradeProposal, TriggerState } from "./store";

export function cloudAuthConfigured(): boolean {
  return env("NEXT_PUBLIC_SUPABASE_URL") !== undefined && env("NEXT_PUBLIC_SUPABASE_ANON_KEY") !== undefined;
}

export function cloudRunnerConfigured(): boolean {
  return env("NEXT_PUBLIC_SUPABASE_URL") !== undefined && env("SUPABASE_SERVICE_ROLE_KEY") !== undefined;
}

let admin: SupabaseClient | undefined;

/** SEC-7: the service-role client bypasses row-level security and must never reach the browser. */
function adminClient(): SupabaseClient | null {
  if (!cloudRunnerConfigured()) return null;
  return (admin ??= createClient(env("NEXT_PUBLIC_SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }));
}

interface DeploymentRow {
  id: string;
  user_id: string;
  name: string;
  workspace: Workspace;
  version: number;
  status: "active" | "paused";
  webhook_secret: string;
  transfer_limit_sol: number | string;
  preview_limit_usd: number | string;
  state: Record<string, TriggerState> | null;
}

interface TradeApprovalRow {
  id: string;
  user_id: string;
  deployment_id: string;
  run_id: string;
  block_id: string;
  source_id: string;
  chain: "solana" | "elysium";
  side: "buy" | "sell";
  token: string;
  amount_usd: number | string;
  status: TradeApproval["status"];
  tx_hash: string | null;
  created_at: string;
}

const COLUMNS = "id,user_id,name,workspace,version,status,webhook_secret,transfer_limit_sol,preview_limit_usd,state";

const toDeployment = (row: DeploymentRow): Deployment => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  workspace: row.workspace,
  version: row.version,
  status: row.status,
  webhookSecret: row.webhook_secret,
  transferLimitSol: Number(row.transfer_limit_sol),
  previewLimitUsd: Number(row.preview_limit_usd),
  state: row.state ?? {},
});

const toTradeApproval = (row: TradeApprovalRow): TradeApproval => ({
  id: row.id,
  userId: row.user_id,
  deploymentId: row.deployment_id,
  runId: row.run_id,
  blockId: row.block_id,
  sourceId: row.source_id,
  chain: row.chain,
  side: row.side,
  token: row.token,
  amountUsd: Number(row.amount_usd),
  status: row.status,
  transactionHash: row.tx_hash,
  createdAt: row.created_at,
});

function check(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export function supabaseCloudStore(): CloudStore | null {
  const db = adminClient();
  if (!db) return null;
  return {
    async listActiveDeployments() {
      const { data, error } = await db.from("deployments").select(COLUMNS).eq("status", "active").limit(500);
      check(error, "Could not load deployments");
      return ((data ?? []) as DeploymentRow[]).map(toDeployment);
    },
    async getDeployment(id) {
      const { data, error } = await db.from("deployments").select(COLUMNS).eq("id", id).maybeSingle();
      check(error, "Could not load the deployment");
      return data ? toDeployment(data as DeploymentRow) : null;
    },
    async saveState(id, state) {
      const { error } = await db.from("deployments").update({ state }).eq("id", id);
      check(error, "Could not save trigger state");
    },
    async saveRun(deployment, receipt) {
      const { error } = await db.from("runs").insert({
        id: receipt.runId,
        deployment_id: deployment.id,
        user_id: deployment.userId,
        outcome: receipt.outcome,
        receipt,
      });
      check(error, "Could not save the run");
    },
    async createApproval(deployment, runId, proposal) {
      const { error } = await db.from("approvals").insert({
        deployment_id: deployment.id,
        user_id: deployment.userId,
        run_id: runId,
        to_address: proposal.to,
        sol: proposal.sol,
        memo: proposal.memo,
      });
      check(error, "Could not save the approval request");
    },
    async createTradeApproval(deployment, runId, proposal: TradeProposal) {
      const { error } = await db.from("trade_approvals").upsert(
        {
          deployment_id: deployment.id,
          user_id: deployment.userId,
          run_id: runId,
          block_id: proposal.blockId,
          source_id: proposal.sourceId,
          chain: proposal.chain,
          side: proposal.side,
          token: proposal.token,
          amount_usd: proposal.usd,
        },
        { onConflict: "deployment_id,block_id,source_id", ignoreDuplicates: true },
      );
      check(error, "Could not save the trade approval");
    },
    async listTradeApprovals(userId) {
      const { data, error } = await db
        .from("trade_approvals")
        .select("id,user_id,deployment_id,run_id,block_id,source_id,chain,side,token,amount_usd,status,tx_hash,created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(100);
      check(error, "Could not load trade approvals");
      return ((data ?? []) as TradeApprovalRow[]).map(toTradeApproval);
    },
    async getTradeApproval(userId, id) {
      const { data, error } = await db
        .from("trade_approvals")
        .select("id,user_id,deployment_id,run_id,block_id,source_id,chain,side,token,amount_usd,status,tx_hash,created_at")
        .eq("user_id", userId)
        .eq("id", id)
        .maybeSingle();
      check(error, "Could not load the trade approval");
      return data ? toTradeApproval(data as TradeApprovalRow) : null;
    },
    async finishTradeApproval(userId, id, status, transactionHash) {
      const { data, error } = await db
        .from("trade_approvals")
        .update({ status, tx_hash: transactionHash ?? null })
        .eq("user_id", userId)
        .eq("id", id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      check(error, "Could not update the trade approval");
      return data !== null;
    },
    memory(deployment) {
      return {
        async get(agent, key) {
          const { data, error } = await db
            .from("agent_memory")
            .select("value")
            .eq("deployment_id", deployment.id)
            .eq("agent", agent)
            .eq("key", key)
            .maybeSingle();
          check(error, "Could not read agent memory");
          return ((data as { value: Value } | null)?.value ?? null) as Value;
        },
        async set(agent, key, value) {
          const { error } = await db.from("agent_memory").upsert({
            deployment_id: deployment.id,
            user_id: deployment.userId,
            agent,
            key,
            value,
            updated_at: new Date().toISOString(),
          });
          check(error, "Could not save agent memory");
        },
      };
    },
  };
}

/**
 * Deletes nonces whose expiry has passed. Best-effort and cheap thanks to the
 * used_nonces_expiry_idx index; keeps the table from growing without bound.
 */
export async function purgeExpiredNonces(now = new Date()): Promise<void> {
  const db = adminClient();
  if (!db) return;
  const { error } = await db.from("used_nonces").delete().lt("expires_at", now.toISOString());
  if (error) throw new Error(`Could not prune expired transaction nonces: ${error.message}`);
}

let lastNoncePurge = 0;
const NONCE_PURGE_INTERVAL_MS = 60_000;

/** Replay protection that holds across serverless instances: the primary key rejects a reused nonce. */
export function supabaseNonceStore(): NonceStore | null {
  const db = adminClient();
  if (!db) return null;
  return {
    async use(nonce, expiresAt) {
      const { error } = await db.from("used_nonces").insert({ nonce, expires_at: new Date(expiresAt).toISOString() });
      if (!error) return true;
      if (error.code === "23505") return false;
      throw new Error(`Could not record the transaction nonce: ${error.message}`);
    },
  };
}

/**
 * Wraps a NonceStore so expired rows are pruned at most once a minute, off the request path.
 * The prune is fire-and-forget: a failed prune is logged, never thrown, because it must not
 * make a legitimate transaction submit fail.
 */
export function withNoncePurge(store: NonceStore): NonceStore {
  return {
    async use(nonce, expiresAt) {
      const now = Date.now();
      if (now - lastNoncePurge >= NONCE_PURGE_INTERVAL_MS) {
        lastNoncePurge = now;
        void purgeExpiredNonces().catch((cause) => {
          console.error("Could not prune expired transaction nonces:", cause instanceof Error ? cause.message : cause);
        });
      }
      return store.use(nonce, expiresAt);
    },
  };
}
