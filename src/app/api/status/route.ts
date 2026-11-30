import { rateLimit, route } from "@/server/http";
import { integrationStatus } from "@/server/status";

export const GET = route(async (request) => {
  // Public endpoint; throttle so it cannot be hammered as a recon/scraping amplifier.
  rateLimit(request, "status", 60);
  return { integrations: integrationStatus() };
});
