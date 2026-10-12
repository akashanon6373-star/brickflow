import { buildProgram } from "@/server/ai";
import { rateLimit, readJson, requireString, route } from "@/server/http";

export const maxDuration = 60;

// AI-5: the key stays on the server and the route is rate limited per IP.
export const POST = route(async (request) => {
  rateLimit(request, "ai-build", 10);
  const prompt = requireString(await readJson(request), "prompt", 1000);
  const result = await buildProgram(prompt);
  return Response.json(result, { status: result.ok ? 200 : 422 });
});
