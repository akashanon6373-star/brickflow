import { fail, rateLimit, route } from "@/server/http";
import { getConnection } from "@/server/solana/config";
import { signatureStatus } from "@/server/solana/tx";

export const GET = route(async (request) => {
  rateLimit(request, "solana-status", 120);
  const signature = new URL(request.url).searchParams.get("signature");
  if (!signature) fail(400, '"signature" is required.');
  return signatureStatus(await getConnection(), signature);
});
