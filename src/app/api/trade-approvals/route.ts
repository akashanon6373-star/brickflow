import { route, fail } from "@/server/http";
import { requireUser } from "@/server/cloud/auth";
import { supabaseCloudStore } from "@/server/cloud/supabase";

export const GET = route(async (request) => {
  const user = await requireUser(request);
  const store = supabaseCloudStore();
  if (!store) fail(503, "Trade approvals are not configured.");
  return { approvals: await store.listTradeApprovals(user.id) };
});
