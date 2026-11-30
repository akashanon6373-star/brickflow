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
    description: body.description,
    logo: body.logo,
    metadataURI: body.metadataURI,
    website: body.website,
    twitter: body.twitter,
    telegram: body.telegram,
    configId: body.configId,
    supply: body.supply,
  });
});
