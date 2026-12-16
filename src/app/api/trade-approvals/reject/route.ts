import { requireUser } from "@/server/cloud/auth";
import { supabaseCloudStore } from "@/server/cloud/supabase";
import { fail, readJson, requireString, route } from "@/server/http";

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const store = supabaseCloudStore();
  if (!store) fail(503, "Trade approvals are not configured.");
  const body = await readJson(request);
  const id = requireString(body, "id", 100);
  const rejected = await store.finishTradeApproval(user.id, id, "rejected");
  if (!rejected) fail(409, "That trade is no longer pending review.");
  return { rejected: true };
});
