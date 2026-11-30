import { fail, rateLimit, readJson, route } from "@/server/http";
import { requireElysiumConfig } from "@/server/elysium/config";
import { verifyElysiumLaunch } from "@/server/elysium/launch";

export const POST = route(async (request) => {
  rateLimit(request, "elysium-verify", 20);
  const body = await readJson(request);
  const config = requireElysiumConfig();
  if (typeof body.txHash !== "string") fail(400, '"txHash" is required.');
  if (typeof body.intent !== "string") fail(400, '"intent" is required.');
  return verifyElysiumLaunch(body.txHash, body.intent, {
    secret: config.intentSecret!,
    chainId: config.chainId!,
  });
});
