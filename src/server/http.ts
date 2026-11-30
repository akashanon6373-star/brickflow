import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";

/** Reads an environment variable, treating blank values as unset. */
export function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}

/** Wraps a route handler so every failure becomes a clear JSON error instead of a silent 500. */
export function route<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Promise<unknown>) {
  return async (request: Request, ...args: Args): Promise<Response> => {
    // Every API response depends on live configuration or data, so none may be prerendered at build time.
    // This stays outside the try block: during a build it rejects on purpose to mark the route as dynamic.
    await connection();
    try {
      const result = await handler(request, ...args);
      return result instanceof Response ? result : Response.json(result);
    } catch (cause) {
      if (cause instanceof HttpError) return Response.json({ error: cause.message }, { status: cause.status });
      console.error(cause);
      return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
    }
  };
}

const MAX_BODY_BYTES = 256 * 1024;

export async function readText(request: Request): Promise<string> {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) fail(413, "The request is too large.");
  return text;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await readText(request);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    fail(400, "The request body must be JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) fail(400, "The request body must be a JSON object.");
  return body as Record<string, unknown>;
}

export function requireString(body: Record<string, unknown>, key: string, maxLength = 2000): string {
  const value = body[key];
  if (typeof value !== "string" || value.trim() === "") fail(400, `"${key}" is required.`);
  if (value.length > maxLength) fail(400, `"${key}" is too long.`);
  return value;
}

/** Constant-time comparison that does not leak the length of the secret. */
export function safeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

/**
 * Best-effort client IP for rate limiting. Uses the right-most `x-forwarded-for` entry: a
 * trusted proxy appends the real client IP at the end of the list, and only the first entry
 * is attacker-controllable, so taking the last one defeats the "rotate the header" bypass.
 *
 * This still assumes the deployment does not let clients forward a spoofed header past the
 * outer proxy. For full protection, configure the proxy/edge to strip or overwrite
 * `x-forwarded-for` and `x-real-ip` from untrusted sources.
 */
function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

const buckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Fixed-window limit per IP. The counters live in this server instance only, so on serverless
 * hosting the effective limit is per instance; move to a shared store before heavy traffic.
 */
export function rateLimit(request: Request, name: string, limit: number, windowMs = 60_000): void {
  const now = Date.now();
  const key = `${name}:${clientIp(request)}`;
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size > 10_000) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (++bucket.count > limit) fail(429, "Too many requests. Please wait a minute and try again.");
}
