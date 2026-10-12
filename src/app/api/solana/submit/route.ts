import { rateLimit, readJson, requireString, route } from "@/server/http";
import { submitSigned } from "@/server/solana/tx";
import { nonceStore } from "@/server/status";

export const maxDuration = 30;

/** Broadcasts a wallet-signed transaction, but only if it is exactly what was reviewed. */
export const POST = route(async (request) => {
  rateLimit(request, "solana-submit", 15);
  const body = await readJson(request);
  return submitSigned(
    { signedTransaction: requireString(body, "signedTransaction", 4000), intent: requireString(body, "intent", 4000) },
    nonceStore(),
  );
});
