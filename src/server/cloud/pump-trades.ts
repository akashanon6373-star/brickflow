import {
  PUMP_AMM_PROGRAM_ID,
  PUMP_PROGRAM_ID,
  PUMP_SDK,
  pumpIdl,
} from "@pump-fun/pump-sdk";
import {
  PublicKey,
  type Connection,
  type VersionedTransactionResponse,
} from "@solana/web3.js";
import { getConnection, resolveCluster } from "../solana/config";

const DEFAULT_MAX_RPC_READS = 20;
const MAX_RPC_READS = 50;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
const NATIVE_SOL_SENTINEL = "11111111111111111111111111111111";
const SIGNATURE_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const PUMP_AMM_BUY_DISCRIMINATOR = Buffer.from([103, 244, 82, 31, 44, 245, 119, 119]);
const PUMP_AMM_SELL_DISCRIMINATOR = Buffer.from([62, 47, 55, 10, 165, 3, 220, 42]);
const PUMP_TRADE_DISCRIMINATOR = Buffer.from(
  pumpIdl.events.find((event) => event.name === "TradeEvent")?.discriminator ?? [],
);

export type PumpTradeRpc = Pick<Connection, "getSignaturesForAddress" | "getTransaction">;

export interface PumpTradeCursor {
  /** True once the initial latest-signature baseline has been established. */
  initialized: boolean;
  /** Latest signature in the last fully scanned polling window. */
  lastSeenSignature: string | null;
  /** Upper boundary of a bounded window that still has older pages to scan. */
  throughSignature: string | null;
  /** Oldest signature already scanned while draining a multi-page window. */
  beforeSignature: string | null;
}

export interface PumpTrade {
  signature: string;
  eventIndex: number;
  mint: string;
  venue: "pump" | "pumpswap";
  side: "buy" | "sell";
  trader: string;
  quoteMint: string;
  /** Raw token units, before applying the mint's decimal precision. */
  tokenAmount: string;
  /** Raw quote units (lamports for SOL-quoted trades). */
  quoteAmount: string;
  /** Unix timestamp in seconds, as a decimal string. */
  timestamp: string;
}

export interface PumpTradePollRequest {
  mint: string;
  cursor?: PumpTradeCursor | null;
  /** Polling reads (signature pages and transactions); excludes connection setup's network check. */
  maxRpcReads?: number;
  /** Signatures requested per page; bounded to keep individual RPC responses small. */
  pageSize?: number;
}

export interface PumpTradePollResult {
  mint: string;
  network: "mainnet-beta";
  trades: PumpTrade[];
  cursor: PumpTradeCursor;
  /** False means older signatures in this window remain for the next poll. */
  complete: boolean;
  /** Signature-page and transaction reads; first-use mainnet genesis verification is separate. */
  rpcReads: number;
}

export interface PumpTradePollOptions {
  /** Injection point for tests; production calls use the configured, verified mainnet RPC. */
  rpc?: PumpTradeRpc;
}

function validSignature(value: unknown): value is string {
  return typeof value === "string" && SIGNATURE_PATTERN.test(value);
}

function parseCursor(value: PumpTradeCursor | null | undefined): PumpTradeCursor {
  if (value === undefined || value === null) {
    return { initialized: false, lastSeenSignature: null, throughSignature: null, beforeSignature: null };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Pump trade cursor must be an object.");
  }

  const { initialized, lastSeenSignature, throughSignature, beforeSignature } = value;
  if (typeof initialized !== "boolean") {
    throw new Error("Pump trade cursor has an invalid initialized flag.");
  }
  if (lastSeenSignature !== null && !validSignature(lastSeenSignature)) {
    throw new Error("Pump trade cursor has an invalid lastSeenSignature.");
  }
  if (throughSignature !== null && !validSignature(throughSignature)) {
    throw new Error("Pump trade cursor has an invalid throughSignature.");
  }
  if (beforeSignature !== null && !validSignature(beforeSignature)) {
    throw new Error("Pump trade cursor has an invalid beforeSignature.");
  }
  if (throughSignature !== null && lastSeenSignature === throughSignature) {
    throw new Error("Pump trade cursor window must advance past lastSeenSignature.");
  }
  if (beforeSignature !== null && throughSignature === null) {
    throw new Error("Pump trade cursor cannot have a page position without an open window.");
  }
  if (!initialized && (lastSeenSignature !== null || throughSignature !== null || beforeSignature !== null)) {
    throw new Error("An uninitialized Pump trade cursor cannot contain signatures.");
  }
  return { initialized, lastSeenSignature, throughSignature, beforeSignature };
}

function validateMint(value: string): PublicKey {
  if (typeof value !== "string" || value.trim() !== value || value.length === 0) {
    throw new Error("A valid Solana mint address is required.");
  }
  try {
    const mint = new PublicKey(value);
    if (mint.toBase58() !== value) throw new Error();
    return mint;
  } catch {
    throw new Error("A valid Solana mint address is required.");
  }
}

function boundedInteger(value: number | undefined, fallback: number, min: number, max: number, label: string) {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < min || resolved > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}.`);
  }
  return resolved;
}

function amount(value: { toString(): string }): string {
  return value.toString();
}

function normalizeQuoteMint(value: PublicKey | string): string {
  const address = typeof value === "string" ? value : value.toBase58();
  return address === NATIVE_SOL_SENTINEL ? WRAPPED_SOL_MINT : address;
}

function keyString(value: PublicKey | string): string {
  return typeof value === "string" ? value : value.toBase58();
}

function tokenMintForAccount(
  transaction: VersionedTransactionResponse,
  tokenAccount: PublicKey,
): string | undefined {
  const keys = transaction.transaction.message
    .getAccountKeys({
      accountKeysFromLookups: transaction.meta?.loadedAddresses ?? undefined,
    })
    .keySegments()
    .flat()
    .map(keyString);
  const accountIndex = keys.indexOf(tokenAccount.toBase58());
  if (accountIndex < 0 || !transaction.meta) return undefined;
  const balances = [
    ...(transaction.meta.preTokenBalances ?? []),
    ...(transaction.meta.postTokenBalances ?? []),
  ];
  return balances.find((balance) => balance.accountIndex === accountIndex)?.mint;
}

function decodeTrades(
  transaction: VersionedTransactionResponse,
  signature: string,
  targetMint: PublicKey,
): PumpTrade[] {
  if (!transaction.meta || transaction.meta.err !== null) return [];
  const logs = transaction.meta.logMessages;
  if (!logs?.length) return [];

  const trades: PumpTrade[] = [];
  const stack: string[] = [];

  for (const line of logs) {
    const parts = line.split(" ");
    if (parts[0] === "Program" && parts[2] === "invoke") {
      stack.push(parts[1]);
      continue;
    }
    if (parts[0] === "Program" && (parts[2] === "success" || parts[2] === "failed:")) {
      const index = stack.lastIndexOf(parts[1]);
      if (index >= 0) stack.splice(index);
      continue;
    }
    if (!line.startsWith("Program data: ")) continue;

    const activeProgram = stack[stack.length - 1];
    if (activeProgram !== PUMP_PROGRAM_ID.toBase58() && activeProgram !== PUMP_AMM_PROGRAM_ID.toBase58()) {
      continue;
    }
    const encoded = line.slice("Program data: ".length);
    if (!encoded || !BASE64_PATTERN.test(encoded)) continue;
    const eventData = Buffer.from(encoded, "base64");
    if (eventData.toString("base64") !== encoded || eventData.length < 8) continue;

    try {
      if (activeProgram === PUMP_PROGRAM_ID.toBase58() && eventData.subarray(0, 8).equals(PUMP_TRADE_DISCRIMINATOR)) {
        const event = PUMP_SDK.decodeTradeEventBc(eventData.subarray(8));
        if (!event.mint.equals(targetMint)) continue;
        trades.push({
          signature,
          eventIndex: trades.length,
          mint: event.mint.toBase58(),
          venue: "pump",
          side: event.isBuy ? "buy" : "sell",
          trader: event.user.toBase58(),
          quoteMint: normalizeQuoteMint(event.quoteMint),
          tokenAmount: amount(event.tokenAmount),
          quoteAmount: amount(event.solAmount),
          timestamp: amount(event.timestamp),
        });
      } else if (
        activeProgram === PUMP_AMM_PROGRAM_ID.toBase58() &&
        eventData.subarray(0, 8).equals(PUMP_AMM_BUY_DISCRIMINATOR)
      ) {
        const event = PUMP_SDK.decodeBuyEventAmm(eventData.subarray(8));
        if (tokenMintForAccount(transaction, event.userBaseTokenAccount) !== targetMint.toBase58()) continue;
        const quoteMint = tokenMintForAccount(transaction, event.userQuoteTokenAccount);
        if (!quoteMint) continue;
        trades.push({
          signature,
          eventIndex: trades.length,
          mint: targetMint.toBase58(),
          venue: "pumpswap",
          side: "buy",
          trader: event.user.toBase58(),
          quoteMint: normalizeQuoteMint(quoteMint),
          tokenAmount: amount(event.baseAmountOut),
          quoteAmount: amount(event.userQuoteAmountIn),
          timestamp: amount(event.timestamp),
        });
      } else if (
        activeProgram === PUMP_AMM_PROGRAM_ID.toBase58() &&
        eventData.subarray(0, 8).equals(PUMP_AMM_SELL_DISCRIMINATOR)
      ) {
        const event = PUMP_SDK.decodeSellEventAmm(eventData.subarray(8));
        if (tokenMintForAccount(transaction, event.userBaseTokenAccount) !== targetMint.toBase58()) continue;
        const quoteMint = tokenMintForAccount(transaction, event.userQuoteTokenAccount);
        if (!quoteMint) continue;
        trades.push({
          signature,
          eventIndex: trades.length,
          mint: targetMint.toBase58(),
          venue: "pumpswap",
          side: "sell",
          trader: event.user.toBase58(),
          quoteMint: normalizeQuoteMint(quoteMint),
          tokenAmount: amount(event.baseAmountIn),
          quoteAmount: amount(event.userQuoteAmountOut),
          timestamp: amount(event.timestamp),
        });
      }
    } catch {
      // Ignore malformed or unsupported event layouts; other valid events remain usable.
    }
  }
  return trades;
}

/**
 * Polls confirmed Pump.fun bonding-curve and PumpSwap trade events for one mint.
 * Reads are capped per call. If the cap is reached mid-backfill, the returned
 * cursor retains the high-water signature and page position for the next poll.
 */
export async function pollPumpTrades(
  request: PumpTradePollRequest,
  options: PumpTradePollOptions = {},
): Promise<PumpTradePollResult> {
  const mint = validateMint(request.mint);
  const cursor = parseCursor(request.cursor);
  const maxRpcReads = boundedInteger(request.maxRpcReads, DEFAULT_MAX_RPC_READS, 2, MAX_RPC_READS, "maxRpcReads");
  const pageSize = boundedInteger(request.pageSize, DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE, "pageSize");
  const rpc = options.rpc ?? (await getConnection(resolveCluster("mainnet-beta")));

  if (!cursor.initialized) {
    let signatures;
    try {
      signatures = await rpc.getSignaturesForAddress(mint, { limit: 1 }, "confirmed");
    } catch {
      throw new Error("Pump trade RPC provider failed while establishing the initial cursor.");
    }
    const latestSignature = signatures[0]?.signature ?? null;
    if (latestSignature !== null && !validSignature(latestSignature)) {
      throw new Error("Pump trade RPC provider returned an invalid signature.");
    }
    return {
      mint: mint.toBase58(),
      network: "mainnet-beta",
      trades: [],
      cursor: {
        initialized: true,
        lastSeenSignature: latestSignature,
        throughSignature: null,
        beforeSignature: null,
      },
      complete: true,
      rpcReads: 1,
    };
  }

  let highWaterSignature = cursor.throughSignature;
  let beforeSignature = cursor.beforeSignature;
  let rpcReads = 0;
  const trades: PumpTrade[] = [];

  while (rpcReads < maxRpcReads) {
    let signatures;
    try {
      signatures = await rpc.getSignaturesForAddress(
        mint,
        {
          limit: pageSize,
          ...(beforeSignature ? { before: beforeSignature } : {}),
          ...(cursor.lastSeenSignature ? { until: cursor.lastSeenSignature } : {}),
        },
        "confirmed",
      );
    } catch {
      throw new Error("Pump trade RPC provider failed while loading signatures.");
    }
    rpcReads++;

    if (signatures.length === 0) {
      beforeSignature = null;
      break;
    }
    if (highWaterSignature === null) highWaterSignature = signatures[0].signature;

    let processed = 0;
    for (const info of signatures) {
      if (rpcReads >= maxRpcReads) break;
      let transaction: VersionedTransactionResponse | null;
      try {
        transaction = await rpc.getTransaction(info.signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });
      } catch {
        throw new Error("Pump trade RPC provider failed while loading a transaction.");
      }
      rpcReads++;
      processed++;
      if (transaction) trades.push(...decodeTrades(transaction, info.signature, mint));
    }

    if (processed < signatures.length) {
      if (processed > 0) beforeSignature = signatures[processed - 1].signature;
      break;
    }
    beforeSignature = signatures[signatures.length - 1].signature;
    if (signatures.length < pageSize) {
      beforeSignature = null;
      break;
    }
  }

  const isComplete = beforeSignature === null;
  const resultCursor: PumpTradeCursor = isComplete
    ? {
        initialized: true,
        lastSeenSignature: highWaterSignature ?? cursor.lastSeenSignature,
        throughSignature: null,
        beforeSignature: null,
      }
    : {
        initialized: true,
        lastSeenSignature: cursor.lastSeenSignature,
        throughSignature: highWaterSignature,
        beforeSignature,
      };
  return {
    mint: mint.toBase58(),
    network: "mainnet-beta",
    trades,
    cursor: resultCursor,
    complete: isComplete,
    rpcReads,
  };
}
