import { fail, rateLimit, readJson, route } from "@/server/http";
import { prepareElysiumLaunch } from "@/server/elysium/launch";

export const POST = route(async (request) => {
  rateLimit(request, "elysium-prepare", 10);
  const body = await readJson(request);
  if (typeof body.owner !== "string") fail(400, '"owner" is required.');
  return prepareElysiumLaunch({
    owner: body.owner,
    name: body.name,
    symbol: body.symbol,
    decimals: body.decimals,
    supply: body.supply,
  });
});
