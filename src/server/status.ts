import { abortableSleep } from "@/engine/demo";
import { aiProvider, aiText } from "./ai";
import type { RunnerServices } from "./cloud/runner";
import { cloudAuthConfigured, cloudRunnerConfigured, supabaseNonceStore, withNoncePurge } from "./cloud/supabase";
import { env } from "./http";
import { getMarket } from "./market";
import { getSolanaConfig } from "./solana/config";
import { memoryNonceStore, type NonceStore } from "./solana/intent";
import { outboundWebhooks, webhooksLive } from "./webhooks";
import { getElysiumConfig } from "./elysium/config";
import { pollMontraTrades } from "./cloud/montra-trades";
import { pollPumpTrades } from "./cloud/pump-trades";

/** The live services used by server-side runs. Each one falls back to a labelled demo when it is not configured. */
export function serverServices(): RunnerServices {
  return {
    market: getMarket().service,
    ai: aiText,
    webhooks: outboundWebhooks,
    pollMontraTrades,
    pollPumpTrades,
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
}

/** DA-4: the honest state of every integration, for the Settings page. */
export function integrationStatus(): Integration[] {
  const market = getMarket();
  const solana = getSolanaConfig();
  const solanaReady = !solana.locked && solana.intentSecret !== undefined;
  const mainnet = solana.cluster === "mainnet-beta";
  const elysium = getElysiumConfig();
  const provider = aiProvider();

  return [
    {
      id: "engine",
      name: "Brick editor & interpreter",
      state: "working",
      detail: "Validation and the execution engine run locally in your browser.",
    },
    {
      id: "ai",
      name: "AI Builder & AI text",
      state: provider === "demo" ? "demo" : "working",
      detail:
        provider === "groq"
          ? "Groq powers AI generation on the server; every program is validated before you see it."
          : provider === "anthropic"
            ? "Anthropic Claude powers AI generation on the server; every program is validated before you see it."
            : "Demo mode: a rule-based planner is used and no AI model is called.",
    },
    {
      id: "market",
      name: "Market data",
      state: market.provider === "demo" ? "demo" : "working",
      detail:
        market.provider === "demo"
          ? "DEMO DATA: fictional sample tokens."
          : `Live from DexScreener for ${market.symbols().join(", ")}. Holder counts are not available from this provider.`,
    },
    {
      id: "webhooks",
      name: "Outbound webhooks",
      state: webhooksLive() ? "working" : "demo",
      detail: webhooksLive() ? "Live, to allowlisted hosts only." : "Simulated: nothing leaves the server.",
    },
    {
      id: "cloud-auth",
      name: "Cloud projects & sign-in",
      state: cloudAuthConfigured() ? "working" : "not-configured",
      detail: cloudAuthConfigured() ? "Sign in to save projects to the cloud." : "Projects stay in this browser.",
    },
    {
      id: "cloud-runner",
      name: "Cloud runner (24/7 agents)",
      state: cloudRunnerConfigured() && env("CRON_SECRET") ? "working" : "not-configured",
      detail:
        cloudRunnerConfigured() && env("CRON_SECRET")
          ? "Deployed agents run on the server schedule. Agents can only propose transactions; a person signs."
          : "Agents only run while this tab is open.",
    },
    {
      id: "solana",
      name: "Solana network",
      state: solanaReady ? "working" : "not-configured",
      detail: solana.locked
        ? "Solana transactions are locked until the server network configuration is complete."
        : !solana.intentSecret
          ? "Add the required server-side signing protection to enable transactions."
          : `${mainnet ? "MAINNET (real funds)" : solana.cluster}. Limit ${solana.maxTxSol} SOL per transfer.`,
    },
    {
      id: "elysium",
      name: "Elysium · Montra launches",
      state: elysium.locked ? "not-configured" : "working",
      detail: elysium.locked
        ? "Elysium launches are locked until the Montra server configuration is complete."
        : `Montra token launches on Elysium chain ${elysium.chainId} using HYPE. Deployment cap: ${elysium.maxDeployNative} HYPE.`,
    },
    {
      id: "swaps",
      name: "Buy & sell execution",
      state: "not-configured",
      detail: "Live Solana and Elysium triggers can create review proposals. Quotes, wallet signing, and transaction verification are not available yet.",
    },
  ];
}
