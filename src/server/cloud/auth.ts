import { createClient } from "@supabase/supabase-js";
import { env, fail } from "../http";

export async function requireUser(request: Request): Promise<{ id: string }> {
  const url = env("NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!url || !anonKey) fail(503, "Cloud sign-in is not configured.");

  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) fail(401, "Sign in to continue.");

  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) fail(401, "Your sign-in has expired. Sign in again.");
  return { id: data.user.id };
}
