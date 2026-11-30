import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Transaction } from "@solana/web3.js";

/** SEC-3: a reviewed transaction must be signed and sent back within this window. */
export const INTENT_TTL_MS = 60_000;

export interface LaunchMeta {
  platform: "pump.fun";
  payer: string;
  mint: string;
  name: string;
  symbol: string;
  uri: string;
  /** Creator fee rate in basis points (0 = Pump.fun's default schedule). */
  creatorFeeBps?: number;
  holderReward?: boolean;
}

export interface TransferMeta {
  from: string;
  to: string;
  lamports: number;
}

export type IntentPayload = {
  v: 1;
  /** SHA-256 of the exact message bytes the person reviewed. */
  hash: string;
  cluster: string;
  exp: number;
  nonce: string;
} & ({ kind: "launch"; meta: LaunchMeta } | { kind: "transfer"; meta: TransferMeta });

export type IntentBody = { kind: "launch"; meta: LaunchMeta } | { kind: "transfer"; meta: TransferMeta };

export interface NonceStore {
  /** Records the nonce; returns false if it was already used. */
  use(nonce: string, expiresAt: number): Promise<boolean>;
}

/** Single-instance replay protection. Serverless deployments should use the database-backed store. */
export function memoryNonceStore(): NonceStore {
  const used = new Map<string, number>();
  return {
    async use(nonce, expiresAt) {
      const now = Date.now();
      for (const [key, exp] of used) if (exp < now) used.delete(key);
      if (used.has(nonce)) return false;
      used.set(nonce, expiresAt);
      return true;
    },
  };
}

export function hashMessage(message: Uint8Array): string {
  return createHash("sha256").update(message).digest("hex");
}

function sign(body: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(body).digest();
}

/** SEC-2: seals what was reviewed with an HMAC over a hash of the exact message bytes. */
export function sealIntent(message: Uint8Array, cluster: string, body: IntentBody, secret: string, now = Date.now()): string {
  const payload: IntentPayload = {
    v: 1,
    hash: hashMessage(message),
    cluster,
    exp: now + INTENT_TTL_MS,
    nonce: randomBytes(16).toString("hex"),
    ...body,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${sign(encoded, secret).toString("base64url")}`;
}

/** Returns the payload only if the seal is genuine. Expiry and reuse are checked separately. */
export function openIntent(token: string, secret: string): IntentPayload | null {
  const [encoded, mac, extra] = token.split(".");
  if (!encoded || !mac || extra !== undefined) return null;
  const expected = sign(encoded, secret);
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString()) as IntentPayload;
    return payload.v === 1 ? payload : null;
  } catch {
    return null;
  }
}

export type Verified = { ok: true; payload: IntentPayload; raw: Buffer } | { ok: false; error: string };

/**
 * SEC-3: a signed transaction is only broadcast when it is byte-identical to what was reviewed,
 * fully signed, under 60 seconds old and never used before.
 */
export async function verifySigned(
  signedBase64: string,
  token: string,
  options: { secret: string; cluster: string; nonces: NonceStore; now?: number },
): Promise<Verified> {
  const now = options.now ?? Date.now();
  const payload = openIntent(token, options.secret);
  if (!payload) return { ok: false, error: "This transaction was not prepared by this server." };
  if (payload.cluster !== options.cluster) return { ok: false, error: "This transaction was prepared for a different network." };
  if (payload.exp < now) return { ok: false, error: "The review expired. Prepare the transaction again." };

  let raw: Buffer;
  let transaction: Transaction;
  try {
    raw = Buffer.from(signedBase64, "base64");
    transaction = Transaction.from(raw);
  } catch {
    return { ok: false, error: "The signed transaction could not be read." };
  }
  if (hashMessage(transaction.serializeMessage()) !== payload.hash) {
    return { ok: false, error: "The signed transaction is not the one that was reviewed." };
  }
  if (!transaction.verifySignatures(true)) {
    return { ok: false, error: "The transaction is missing a signature or has an invalid one." };
  }
  if (!(await options.nonces.use(payload.nonce, payload.exp))) {
    return { ok: false, error: "This transaction was already submitted." };
  }
  return { ok: true, payload, raw };
}
