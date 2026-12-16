/**
 * Input validation for the tracker's public endpoints.
 *
 * Two concerns, kept separate:
 *   1. `validateMint` — is the string a well-formed Solana base58 public key?
 *      Pure, no chain access, no dependencies beyond base58 decoding.
 *   2. `assertMintExists` — does the account actually exist on the cluster?
 *      Requires an injected connection so this module stays pure and testable
 *      without a live RPC. When no connection is supplied it reports the mint
 *      as "unverified", not as valid — we never assume existence.
 */
import { PublicKey } from "@solana/web3.js";

export interface MintValidation {
  valid: boolean;
  /** The normalized base58 form, when the input parsed to a public key. */
  normalized: string | null;
  reason: string | null;
}

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * A Solana public key is a 32-byte ed25519 point encoded in base58. We do a
 * cheap structural check first (charset + length) and then attempt a strict
 * decode. An empty-string "null" pubkey or any non-base58 input is invalid.
 */
export function validateMint(input: string): MintValidation {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { valid: false, normalized: null, reason: "empty input" };
  }
  if (!BASE58_RE.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      reason: "not valid base58 (unexpected characters or length)",
    };
  }
  try {
    const key = new PublicKey(trimmed);
    return { valid: true, normalized: key.toBase58(), reason: null };
  } catch {
    return {
      valid: false,
      normalized: null,
      reason: "does not decode to a 32-byte public key",
    };
  }
}

/** A connection-shaped interface so tests can inject a fake. */
export interface MintProbe {
  /** Fetch account info; return null when the account does not exist. */
  probe(mint: string): Promise<{ exists: boolean; dataLength: number } | null>;
}

export interface MintExistence {
  /** True only when the injected probe confirmed the account exists. */
  confirmed: boolean;
  /** True when no probe was available and existence is unverified. */
  unverified: boolean;
  dataLength: number | null;
  reason: string;
}

/**
 * Check mint existence through an injected probe. No probe => `unverified`,
 * never assumed-exists. This is where a Helius/RPC lookup would plug in.
 */
export async function assertMintExists(
  mint: string,
  probe: MintProbe | null,
): Promise<MintExistence> {
  if (!probe) {
    return {
      confirmed: false,
      unverified: true,
      dataLength: null,
      reason: "no chain connection configured; existence unverified",
    };
  }
  const result = await probe.probe(mint);
  if (result === null) {
    return {
      confirmed: false,
      unverified: false,
      dataLength: null,
      reason: "probe returned no data (RPC error or unavailable)",
    };
  }
  if (!result.exists) {
    return {
      confirmed: false,
      unverified: false,
      dataLength: null,
      reason: "account does not exist on this cluster",
    };
  }
  return {
    confirmed: true,
    unverified: false,
    dataLength: result.dataLength,
    reason: "account confirmed on cluster",
  };
}
