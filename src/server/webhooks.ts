import type { Services } from "@/engine/types";
import { env } from "./http";

export function webhooksLive(): boolean {
  return env("WEBHOOK_LIVE") === "true" && allowlist().length > 0;
}

function allowlist(): string[] {
  return (env("WEBHOOK_ALLOWLIST") ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

/** DA-3: outbound webhooks are simulated unless explicitly enabled, and then only to allowlisted hosts over HTTPS. */
export const outboundWebhooks: Services["webhooks"] = {
  async send(url, body) {
    if (!webhooksLive()) return { delivered: false, simulated: true };

    let target: URL;
    try {
      target = new URL(url);
    } catch {
      throw new Error("the webhook URL is not valid");
    }
    if (target.protocol !== "https:") throw new Error("webhooks must use https");
    if (!allowlist().includes(target.hostname.toLowerCase())) {
      throw new Error(`${target.hostname} is not on the webhook allowlist`);
    }

    const response = await fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // `content` is what Discord reads and `text` is what Slack reads.
      body: JSON.stringify({ content: body.slice(0, 1900), text: body.slice(0, 1900) }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    return { delivered: response.ok, simulated: false, status: response.status };
  },
};
