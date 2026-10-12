import { createHmac } from "node:crypto";
import { safeEqual } from "../http";

const MAX_AGE_MS = 5 * 60_000;

export function signHook(secret: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Returns null when the request is genuine and recent, otherwise the reason it was refused. */
export function verifyHookSignature(input: {
  secret: string | undefined;
  signature: string | null;
  timestamp: string | null;
  body: string;
  now?: number;
}): string | null {
  const { secret, signature, timestamp, body } = input;
  if (!secret || !signature || !timestamp) return "missing signature";
  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs((input.now ?? Date.now()) - sentAt) > MAX_AGE_MS) return "stale timestamp";
  return safeEqual(signature.toLowerCase(), signHook(secret, timestamp, body)) ? null : "bad signature";
}
