import { Connection, clusterApiUrl } from "@solana/web3.js";
import { env, fail } from "../http";

export type Cluster = "devnet" | "testnet" | "mainnet-beta" | "localnet";

const CLUSTERS: readonly Cluster[] = ["devnet", "testnet", "mainnet-beta", "localnet"];
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const DEFAULT_MAX_TX_SOL = 0.5;

export interface SolanaConfig {
  cluster: Cluster;
  rpcUrl: string;
  /** SEC-4: server-wide cap on any single transfer. */
  maxTxSol: number;
  intentSecret: string | undefined;
  /** Set when the configuration must not be used, with the reason. */
  locked: string | undefined;
}

export function getSolanaConfig(override?: Cluster): SolanaConfig {
  // With an override (a user-picked launch network) the RPC comes from the public
  // endpoint for that cluster; the genesis-hash check below still proves the endpoint
  // really is that network. The env RPC applies only to the configured default cluster.
  const requested = override ?? env("SOLANA_CLUSTER") ?? "devnet";
  const cluster = (CLUSTERS as readonly string[]).includes(requested) ? (requested as Cluster) : "devnet";
  const rpcUrl =
    override === undefined
      ? env("SOLANA_RPC_URL") ?? (cluster === "localnet" ? "http://127.0.0.1:8899" : clusterApiUrl(cluster))
      : cluster === "localnet"
        ? "http://127.0.0.1:8899"
        : clusterApiUrl(cluster);
  const cap = Number(env("SOLANA_MAX_TX_SOL") ?? DEFAULT_MAX_TX_SOL);
  const secret = env("TX_INTENT_SECRET");

  let locked: string | undefined;
  if (requested !== cluster) {
    locked = `Cluster "${requested}" is not one of ${CLUSTERS.join(", ")}.`;
  } else if (cluster === "mainnet-beta" && env("SOLANA_ALLOW_MAINNET") !== "true") {
    // SEC-5: mainnet needs two explicit settings, so it cannot be switched on by accident.
    locked = "Mainnet is locked. Set SOLANA_ALLOW_MAINNET=true to use real funds.";
  } else if (!Number.isFinite(cap) || cap <= 0) {
    locked = "SOLANA_MAX_TX_SOL must be a number above zero.";
  }

  return {
    cluster,
    rpcUrl,
    maxTxSol: Number.isFinite(cap) && cap > 0 ? cap : DEFAULT_MAX_TX_SOL,
    intentSecret: secret && secret.length >= 32 ? secret : undefined,
    locked,
  };
}

/** Networks a user may pick as a launch target: test networks always, mainnet only when unlocked. */
export function availableLaunchClusters(): Cluster[] {
  const list: Cluster[] = ["devnet", "testnet"];
  if (env("SOLANA_ALLOW_MAINNET") === "true") list.push("mainnet-beta");
  return list;
}

/** Resolves an optional user-picked cluster to a locked-safe config, or fails with the reason. */
export function resolveCluster(requested: unknown): SolanaConfig {
  const config = typeof requested === "string" ? getSolanaConfig(requested as Cluster) : getSolanaConfig();
  if (config.locked) fail(503, config.locked);
  return config;
}

const genesisByRpc = new Map<string, string>();

/**
 * Returns a connection only when the RPC endpoint really is the configured network.
 * A mainnet RPC behind a non-mainnet setting (or the reverse) is refused.
 */
export async function getConnection(config: SolanaConfig = getSolanaConfig()): Promise<Connection> {
  if (config.locked) fail(503, config.locked);
  const connection = new Connection(config.rpcUrl, "confirmed");

  let genesis = genesisByRpc.get(config.rpcUrl);
  if (!genesis) {
    try {
      genesis = await connection.getGenesisHash();
    } catch {
      fail(502, "The Solana RPC endpoint is not responding.");
    }
    genesisByRpc.set(config.rpcUrl, genesis);
  }
  const rpcIsMainnet = genesis === MAINNET_GENESIS;
  if (rpcIsMainnet && config.cluster !== "mainnet-beta") {
    fail(503, `SOLANA_RPC_URL points at mainnet but SOLANA_CLUSTER is ${config.cluster}. Refusing to continue.`);
  }
  if (!rpcIsMainnet && config.cluster === "mainnet-beta") {
    fail(503, "SOLANA_CLUSTER is mainnet-beta but SOLANA_RPC_URL is not a mainnet endpoint. Refusing to continue.");
  }
  return connection;
}

export function requireIntentSecret(config: SolanaConfig): string {
  if (!config.intentSecret) fail(503, "Transactions are not configured: set TX_INTENT_SECRET to at least 32 characters.");
  return config.intentSecret;
}
