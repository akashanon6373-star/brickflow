import { rateLimit, route } from "@/server/http";
import { getMontraLaunchOptions } from "@/server/elysium/launch";

export const GET = route(async (request) => {
  // The launch menu reads up to 100 rows off the shared Montra RPC; throttle so a single
  // client cannot amplify RPC load by polling this unauthenticated endpoint.
  rateLimit(request, "elysium-configs", 20);
  return getMontraLaunchOptions();
});
