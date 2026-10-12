import { tick } from "@/server/cloud/runner";
import { supabaseCloudStore } from "@/server/cloud/supabase";
import { env, fail, route, safeEqual } from "@/server/http";
import { getSolanaConfig } from "@/server/solana/config";
import { serverServices } from "@/server/status";

export const maxDuration = 60;

/** SEC-6: the scheduler must present CRON_SECRET. Called every 5 minutes by GitHub Actions. */
const handler = route(async (request) => {
  const secret = env("CRON_SECRET");
  if (!secret) fail(503, "The cloud runner is not configured: set CRON_SECRET.");
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!safeEqual(given, secret)) fail(401, "Unauthorized.");

  const store = supabaseCloudStore();
  if (!store) fail(503, "The cloud runner is not configured: set SUPABASE_SERVICE_ROLE_KEY.");
  return tick(store, { services: serverServices(), maxTransferSol: getSolanaConfig().maxTxSol });
});

export const GET = handler;
export const POST = handler;
