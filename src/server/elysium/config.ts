import { createPublicClient, http } from "viem";
import { env, fail } from "../http";

export interface ElysiumConfig {
  rpcUrl: string | undefined;
  chainId: number | undefined;
  blockExplorer: string | undefined;
  intentSecret: string | undefined;
  maxDeployNative: number;
  locked: string | undefined;
}

export function getElysiumConfig(): ElysiumConfig {
  const rpcUrl = env("ELYSIUM_RPC_URL");
  const chainIdText = env("ELYSIUM_CHAIN_ID");
  const chainId = chainIdText ? Number(chainIdText) : undefined;
  const blockExplorer = env("ELYSIUM_BLOCK_EXPLORER");
  const secret = env("TX_INTENT_SECRET");
  const cap = Number(env("ELYSIUM_MAX_DEPLOY_NATIVE") ?? 1);

  let locked: string | undefined;
  if (!rpcUrl) locked = "Set ELYSIUM_RPC_URL to enable Elysium launches.";
  else if (!chainIdText || !Number.isSafeInteger(chainId) || (chainId ?? 0) <= 0) {
    locked = "Set ELYSIUM_CHAIN_ID to the Elysium mainnet chain ID.";
  } else if (env("ELYSIUM_ALLOW_MAINNET") !== "true") {
    locked = "Elysium mainnet is locked. Set ELYSIUM_ALLOW_MAINNET=true after verifying the network.";
  } else if (!secret || secret.length < 32) {
    locked = "Set TX_INTENT_SECRET to at least 32 characters.";
  } else if (!Number.isFinite(cap) || cap <= 0) {
    locked = "ELYSIUM_MAX_DEPLOY_NATIVE must be a number above zero.";
  }

  return {
    rpcUrl,
    chainId,
    blockExplorer: blockExplorer?.replace(/\/$/, ""),
    intentSecret: secret && secret.length >= 32 ? secret : undefined,
    maxDeployNative: Number.isFinite(cap) && cap > 0 ? cap : 1,
    locked,
  };
}

export function requireElysiumConfig(): ElysiumConfig {
  const config = getElysiumConfig();
  if (config.locked) fail(503, config.locked);
  return config;
}

export function getElysiumClient(config: ElysiumConfig = requireElysiumConfig()) {
  return createPublicClient({
    chain: {
      id: config.chainId!,
      name: "Elysium",
      nativeCurrency: { name: "Native Coin", symbol: "ELYS", decimals: 18 },
      rpcUrls: { default: { http: [config.rpcUrl!] } },
    },
    transport: http(config.rpcUrl),
  });
}
