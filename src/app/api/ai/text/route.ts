import { aiText } from "@/server/ai";
import { rateLimit, readJson, requireString, route } from "@/server/http";

export const maxDuration = 30;

export const POST = route(async (request) => {
  rateLimit(request, "ai-text", 30);
  const prompt = requireString(await readJson(request), "prompt", 4000);
  return aiText.text(prompt);
});
