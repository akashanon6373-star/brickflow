import type { Services } from "@/engine/types";
import { env } from "./http";

function hostAllowlist(): string[] {
  return (env("WEBHOOK_ALLOWLIST") ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Optional strict mode: exact full URLs (host + path) the app may send to. When set, a target
 * that does not match one of these verbatim is refused even if its host is on WEBHOOK_ALLOWLIST.
 * This closes the "any allowlisted host, but the caller picks the specific webhook path/token"
 * abuse that a host-level allowlist alone cannot.
 */
function urlAllowlist(): string[] {
  return (env("WEBHOOK_ALLOWED_URLS") ?? "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
}

export function webhooksLive(): boolean {
  return env("WEBHOOK_LIVE") === "true" && (hostAllowlist().length > 0 || urlAllowlist().length > 0);
}

/** Global cap so one client cannot flood outbound sends regardless of IP rotation. */
const MAX_LIVE_SENDS_PER_WINDOW = 50;
const WINDOW_MS = 60_000;
const windowState = { sent: 0, resetAt: 0 };

function withinGlobalCap(now = Date.now()): boolean {
  if (now >= windowState.resetAt) {
    windowState.sent = 0;
    windowState.resetAt = now + WINDOW_MS;
  }
  if (windowState.sent >= MAX_LIVE_SENDS_PER_WINDOW) return false;
  windowState.sent += 1;
  return true;
}

/**
 * DA-3: outbound webhooks are simulated unless explicitly enabled. When live, a target must be
 * HTTPS and allowed: an exact match in WEBHOOK_ALLOWED_URLS, or (if that list is unset) its host
 * in WEBHOOK_ALLOWLIST.
 */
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

    const exactUrls = urlAllowlist();
    if (exactUrls.length > 0) {
      if (!exactUrls.includes(target.toString())) {
        throw new Error(`${target.hostname} is not an explicitly allowed webhook URL`);
      }
    } else if (!hostAllowlist().includes(target.hostname.toLowerCase())) {
      throw new Error(`${target.hostname} is not on the webhook allowlist`);
    }

    if (!withinGlobalCap()) throw new Error("too many webhook sends; try again in a minute");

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
