import { fail, rateLimit, readJson, route } from "@/server/http";
import { getConnection, getSolanaConfig } from "@/server/solana/config";
import { airdrop, balance } from "@/server/solana/tx";

/** GET ?address= returns the balance; without an address it reports whether the RPC endpoint is healthy. */
export const GET = route(async (request) => {
  rateLimit(request, "solana-wallet", 60);
  const address = new URL(request.url).searchParams.get("address");
  if (address) return balance(address);
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  try {
    return { network: config.cluster, healthy: true, slot: await connection.getSlot("confirmed"), maxTxSol: config.maxTxSol };
  } catch {
    fail(502, "The Solana RPC endpoint is not responding.");
  }
});

/** POST {address} requests 1 test SOL. Refused on mainnet. */
export const POST = route(async (request) => {
  rateLimit(request, "solana-airdrop", 3);
  return airdrop((await readJson(request)).address);
});
