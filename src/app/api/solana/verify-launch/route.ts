import { rateLimit, readJson, requireString, route } from "@/server/http";
import { verifyLaunch } from "@/server/solana/tx";

export const maxDuration = 30;

/** Reads a confirmed launch back from the chain. A launch may only be listed when `verified` is true. */
export const POST = route(async (request) => {
  rateLimit(request, "solana-verify", 30);
  const body = await readJson(request);
  return verifyLaunch({ signature: requireString(body, "signature", 200), intent: requireString(body, "intent", 4000) });
});
