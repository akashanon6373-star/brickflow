const MONTRA_API = "https://api.montramarkets.xyz/api/tokens";
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 1_048_576;
const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;
const HASH_PATTERN = /^0x[a-fA-F0-9]{64}$/;
const UINT256_DECIMAL_PATTERN = /^\d{1,78}$/;
const MAX_UINT256 = (1n << 256n) - 1n;

export type MontraTradesErrorKind = "input" | "provider" | "timeout";

export class MontraTradesError extends Error {
  constructor(message: string, readonly kind: MontraTradesErrorKind) {
    super(message);
    this.name = "MontraTradesError";
  }
}

export interface MontraTrade {
  id: string;
  isBuy: boolean;
  /** Raw integer quote amount in the quote asset's smallest units. */
  quoteAmount: string;
  /** Quote amount normalized using the pool quote's decimals. */
  quoteAmountNormalized: number;
  /** Raw integer token amount; token decimals are token-specific. */
  tokenAmount: string;
  sender: string;
  txHash: string;
  block: number;
  logIndex: number;
  quoteUsd: number;
  volumeUsd: number;
}

export interface MontraQuote {
  address: string;
  symbol: string;
  decimals: number;
  usd: number;
}

export interface MontraTradesCursor {
  /** Cursor supplied to Montra; null means the newest page was requested. */
  requestedBefore: string | null;
  /** Pass this value as `before` to continue paging toward older trades. */
  nextBefore: string | null;
  /** Newest trade ID; retain it as the scheduler's deduplication watermark. */
  latestId: string | null;
  /** True when a full page was returned; Montra does not provide a total here. */
  mayHaveMore: boolean;
}

export interface MontraTradesResult {
  token: `0x${string}`;
  poolId: string;
  quote: MontraQuote;
  quoteUsd: number;
  trades: MontraTrade[];
  cursor: MontraTradesCursor;
}

export interface PollMontraTradesOptions {
  /** Montra's `before` trade ID. Omit it to fetch the newest page. */
  before?: string;
  /** Requested page size, bounded to 1–100. */
  limit?: number;
  /** Per-request timeout, bounded to 1–15,000 ms. */
  timeoutMs?: number;
  /** Injection point for deterministic tests; production uses global fetch. */
  fetcher?: typeof fetch;
}

function inputError(message: string): never {
  throw new MontraTradesError(message, "input");
}

function providerError(message: string): never {
  throw new MontraTradesError(message, "provider");
}

function validateOptions(options: PollMontraTradesOptions) {
  const limit = options.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    inputError(`Montra trade limit must be an integer from 1 to ${MAX_LIMIT}.`);
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    inputError(`Montra timeout must be an integer from 1 to ${MAX_TIMEOUT_MS} ms.`);
  }

  let before: string | null = null;
  if (options.before !== undefined && options.before !== "") {
    before = options.before.trim();
    if (before.length === 0 || before.length > 256 || /[\u0000-\u001f\u007f]/.test(before)) {
      inputError("Montra before cursor must be a non-empty trade ID of at most 256 characters.");
    }
  }
  return { before, limit, timeoutMs };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function finiteNumber(value: unknown, field: string, positive = false): number {
  if (typeof value !== "number" && typeof value !== "string") {
    providerError(`Montra response has an invalid ${field}.`);
  }
  if (typeof value === "string" && value.trim() === "") {
    providerError(`Montra response has an invalid ${field}.`);
  }
  const result = Number(value);
  if (!Number.isFinite(result) || (positive ? result <= 0 : result < 0)) {
    providerError(`Montra response has an invalid ${field}.`);
  }
  return result;
}

function smallestUnitAmount(value: unknown, field: string): string {
  if (typeof value !== "string" || !UINT256_DECIMAL_PATTERN.test(value)) {
    providerError(`Montra response has an invalid ${field}.`);
  }
  const amount = BigInt(value);
  if (amount <= 0n || amount > MAX_UINT256) providerError(`Montra response has an invalid ${field}.`);
  return value;
}

function normalizeQuoteAmount(rawAmount: string, decimals: number, field: string): number {
  const amount = BigInt(rawAmount);
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const decimal = decimals === 0
    ? whole.toString()
    : `${whole}.${(amount % scale).toString().padStart(decimals, "0")}`;
  const normalized = Number(decimal);
  if (!Number.isFinite(normalized) || normalized <= 0) {
    providerError(`Montra response has an unrepresentable ${field}.`);
  }
  return normalized;
}

function tradeId(value: unknown): string {
  if ((typeof value !== "string" && typeof value !== "number") || String(value).length === 0) {
    providerError("Montra response has an invalid trade ID.");
  }
  const id = String(value);
  if (id.length > 256 || /[\u0000-\u001f\u007f]/.test(id)) {
    providerError("Montra response has an invalid trade ID.");
  }
  return id;
}

function poolId(value: unknown): string {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) providerError("Montra token response has an invalid poolId.");
    return String(value);
  }
  if (typeof value !== "string" || value.trim() === "" || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) {
    providerError("Montra token response has an invalid poolId.");
  }
  return value;
}

function integer(value: unknown, field: string): number {
  const result = finiteNumber(value, field);
  if (!Number.isSafeInteger(result)) providerError(`Montra response has an invalid ${field}.`);
  return result;
}

async function readBoundedJson(response: Response, endpoint: string): Promise<unknown> {
  const contentLength = response.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > MAX_RESPONSE_BYTES) {
    providerError(`Montra ${endpoint} response exceeds the ${MAX_RESPONSE_BYTES}-byte limit.`);
  }
  if (!response.body) providerError(`Montra ${endpoint} response was empty.`);

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // The size-limit error remains the useful provider diagnostic.
        }
        providerError(`Montra ${endpoint} response exceeds the ${MAX_RESPONSE_BYTES}-byte limit.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    providerError(`Montra ${endpoint} returned invalid JSON.`);
  }
}

async function getJson(
  url: URL,
  endpoint: string,
  timeoutMs: number,
  fetcher: typeof fetch,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, {
      method: "GET",
      headers: { accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) {
      providerError(`Montra ${endpoint} request failed with HTTP ${response.status}.`);
    }
    return await readBoundedJson(response, endpoint);
  } catch (cause) {
    if (cause instanceof MontraTradesError) throw cause;
    if (controller.signal.aborted) {
      throw new MontraTradesError(`Montra ${endpoint} request timed out after ${timeoutMs} ms.`, "timeout");
    }
    throw new MontraTradesError(
      `Montra ${endpoint} request failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      "provider",
    );
  } finally {
    clearTimeout(timeout);
  }
}

function parseTokenCard(payload: unknown): { poolId: string; quote: MontraQuote } {
  const token = asRecord(payload);
  if (!token) providerError("Montra token response was invalid.");
  const parsedPoolId = poolId(token.poolId);
  const quote = asRecord(token.quote);
  if (!quote) providerError("Montra token response is missing quote metadata.");
  if (typeof quote.address !== "string" || !ADDRESS_PATTERN.test(quote.address)) {
    providerError("Montra token response has an invalid quote address.");
  }
  const symbol = typeof quote.symbol === "string" ? quote.symbol.trim() : "";
  if (symbol === "" || symbol.length > 32 || /[\u0000-\u001f\u007f]/.test(symbol)) {
    providerError("Montra token response has an invalid quote symbol.");
  }
  const decimals = integer(quote.decimals, "quote.decimals");
  if (decimals > 255) providerError("Montra token response has invalid quote decimals.");
  return {
    poolId: parsedPoolId,
    quote: {
      address: quote.address.toLowerCase(),
      symbol,
      decimals,
      usd: finiteNumber(quote.usd, "quote.usd", true),
    },
  };
}

function parseTrades(payload: unknown, quote: MontraQuote): MontraTrade[] {
  const record = asRecord(payload);
  const rows = record?.trades;
  if (!Array.isArray(rows)) providerError("Montra trades response did not contain a trade list.");

  return rows.map((row, index) => {
    const item = asRecord(row);
    if (!item) providerError(`Montra trade ${index} was invalid.`);
    const sender = item.sender;
    const txHash = item.txHash;
    if (typeof sender !== "string" || !ADDRESS_PATTERN.test(sender)) {
      providerError(`Montra trade ${index} has an invalid sender.`);
    }
    if (typeof txHash !== "string" || !HASH_PATTERN.test(txHash)) {
      providerError(`Montra trade ${index} has an invalid transaction hash.`);
    }
    if (typeof item.isBuy !== "boolean") {
      providerError(`Montra trade ${index} has an invalid isBuy value.`);
    }
    const quoteAmount = smallestUnitAmount(item.quoteAmount, `trade ${index} quoteAmount`);
    const quoteAmountNormalized = normalizeQuoteAmount(
      quoteAmount,
      quote.decimals,
      `trade ${index} quoteAmount`,
    );
    const tokenAmount = smallestUnitAmount(item.tokenAmount, `trade ${index} tokenAmount`);
    const volumeUsd = quoteAmountNormalized * quote.usd;
    if (!Number.isFinite(volumeUsd) || volumeUsd <= 0) {
      providerError(`Montra trade ${index} has an invalid USD volume.`);
    }
    return {
      id: tradeId(item.id),
      isBuy: item.isBuy,
      quoteAmount,
      quoteAmountNormalized,
      tokenAmount,
      sender,
      txHash,
      block: integer(item.block, `trade ${index} block`),
      logIndex: integer(item.logIndex, `trade ${index} logIndex`),
      quoteUsd: quote.usd,
      volumeUsd,
    };
  });
}

/** Read one bounded newest-first page from Montra; this helper never writes or signs transactions. */
export async function pollMontraTrades(
  tokenAddress: string,
  options: PollMontraTradesOptions = {},
): Promise<MontraTradesResult> {
  const token = tokenAddress.trim();
  if (!ADDRESS_PATTERN.test(token)) inputError("Montra token address must be a valid EVM address.");
  const { before, limit, timeoutMs } = validateOptions(options);
  const fetcher = options.fetcher ?? fetch;
  const normalizedToken = token.toLowerCase() as `0x${string}`;

  const tradesUrl = new URL(`${MONTRA_API}/${normalizedToken}/trades`);
  tradesUrl.searchParams.set("before", before ?? "");
  tradesUrl.searchParams.set("limit", String(limit));
  const tokenUrl = new URL(`${MONTRA_API}/${normalizedToken}`);
  const [tradesPayload, tokenPayload] = await Promise.all([
    getJson(tradesUrl, "trades", timeoutMs, fetcher),
    getJson(tokenUrl, "token", timeoutMs, fetcher),
  ]);
  const { poolId, quote } = parseTokenCard(tokenPayload);
  const trades = parseTrades(tradesPayload, quote);
  if (trades.length > limit) {
    providerError(`Montra returned more than the requested ${limit} trades.`);
  }

  return {
    token: normalizedToken,
    poolId,
    quote,
    quoteUsd: quote.usd,
    trades,
    cursor: {
      requestedBefore: before,
      nextBefore: trades.at(-1)?.id ?? null,
      latestId: trades[0]?.id ?? null,
      mayHaveMore: trades.length === limit,
    },
  };
}
