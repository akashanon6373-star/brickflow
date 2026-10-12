import { fail, rateLimit, readJson, requireString, route } from "@/server/http";
import { outboundWebhooks } from "@/server/webhooks";

export const POST = route(async (request) => {
  rateLimit(request, "webhook-send", 20);
  const body = await readJson(request);
  const url = requireString(body, "url", 500);
  const text = requireString(body, "body", 4000);
  try {
    return await outboundWebhooks.send(url, text);
  } catch (cause) {
    fail(400, `Webhook not sent: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
});
