import { abortableSleep } from "@/engine/demo";
import { aiLive, aiText } from "./ai";
import type { RunnerServices } from "./cloud/runner";
import { cloudAuthConfigured, cloudRunnerConfigured, supabaseNonceStore, withNoncePurge } from "./cloud/supabase";
import { env } from "./http";
import { getMarket } from "./market";
import { getSolanaConfig } from "./solana/config";
import { memoryNonceStore, type NonceStore } from "./solana/intent";
import { outboundWebhooks, webhooksLive } from "./webhooks";
import { getElysiumConfig } from "./elysium/config";

/** The live services used by server-side runs. Each one falls back to a labelled demo when it is not configured. */
export function serverServices(): RunnerServices {
  return {
    market: getMarket().service,
    ai: aiText,
    webhooks: outboundWebhooks,
    now: () => Date.now(),
    sleep: abortableSleep,
  };
}

const localNonces = memoryNonceStore();

export function nonceStore(): NonceStore {
  const dbStore = supabaseNonceStore();
  return dbStore ? withNoncePurge(dbStore) : localNonces;
}

export type IntegrationState = "working" | "demo" | "not-configured";

export interface Integration {
  id: string;
  name: string;
  state: IntegrationState;
  detail: string;
  /** Names of the settings involved. Values are never included. */
  settings: string[];
}

/** DA-4: the honest state of every integration, for the Settings page. */
export function integrationStatus(): Integration[] {
  const market = getMarket();
  const solana = getSolanaConfig();
  const solanaReady = !solana.locked && solana.intentSecret !== undefined;
  const mainnet = solana.cluster === "mainnet-beta";
  const elysium = getElysiumConfig();

  return [
    {
      id: "engine",
      name: "Brick editor & interpreter",
      state: "working",
      detail: "Validation and the execution engine run locally in your browser.",
      settings: [],
    },
    {
      id: "ai",
      name: "AI Builder & AI text",
      state: aiLive() ? "working" : "demo",
      detail: aiLive()
        ? "Claude builds programs on the server; every program is validated before you see it."
        : "Demo mode: a rule-based planner is used and no AI model is called.",
      settings: ["ANTHROPIC_API_KEY"],
    },
    {
      id: "market",
      name: "Market data",
      state: market.provider === "demo" ? "demo" : "working",
      detail:
        market.provider === "demo"
          ? "DEMO DATA: fictional sample tokens."
          : `Live from DexScreener for ${market.symbols().join(", ")}. Holder counts are not available from this provider.`,
      settings: ["MARKET_DATA_PROVIDER", "MARKET_TOKENS", "MARKET_CHAIN"],
    },
    {
      id: "webhooks",
      name: "Outbound webhooks",
      state: webhooksLive() ? "working" : "demo",
      detail: webhooksLive() ? "Live, to allowlisted hosts only." : "Simulated: nothing leaves the server.",
      settings: ["WEBHOOK_LIVE", "WEBHOOK_ALLOWLIST"],
    },
    {
      id: "cloud-auth",
      name: "Cloud projects & sign-in",
      state: cloudAuthConfigured() ? "working" : "not-configured",
      detail: cloudAuthConfigured() ? "Sign in to save projects to the cloud." : "Projects stay in this browser.",
      settings: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    },
    {
      id: "cloud-runner",
      name: "Cloud runner (24/7 agents)",
      state: cloudRunnerConfigured() && env("CRON_SECRET") ? "working" : "not-configured",
      detail:
        cloudRunnerConfigured() && env("CRON_SECRET")
          ? "Deployed agents run on the server schedule. Agents can only propose transactions; a person signs."
          : "Agents only run while this tab is open.",
      settings: ["SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET"],
    },
    {
      id: "solana",
      name: "Solana network",
      state: solanaReady ? "working" : "not-configured",
      detail: solana.locked
        ? solana.locked
        : !solana.intentSecret
          ? "Set TX_INTENT_SECRET (at least 32 characters) to enable transactions."
          : `${mainnet ? "MAINNET (real funds)" : solana.cluster}. Limit ${solana.maxTxSol} SOL per transfer.`,
      settings: ["SOLANA_CLUSTER", "SOLANA_RPC_URL", "SOLANA_ALLOW_MAINNET", "SOLANA_MAX_TX_SOL", "TX_INTENT_SECRET"],
    },
    {
      id: "elysium",
      name: "Elysium · Montra launches",
      state: elysium.locked ? "not-configured" : "working",
      detail: elysium.locked
        ? elysium.locked
        : `Montra token launches on Elysium chain ${elysium.chainId} using HYPE. Deployment cap: ${elysium.maxDeployNative} HYPE.`,
      settings: ["ELYSIUM_RPC_URL", "ELYSIUM_CHAIN_ID", "ELYSIUM_BLOCK_EXPLORER", "ELYSIUM_ALLOW_MAINNET", "ELYSIUM_MAX_DEPLOY_NATIVE", "TX_INTENT_SECRET"],
    },
    {
      id: "swaps",
      name: "Buy & sell execution",
      state: "not-configured",
      detail: "Not built. Buy and sell bricks record previews only; nothing is signed or sent.",
      settings: [],
    },
  ];
}
