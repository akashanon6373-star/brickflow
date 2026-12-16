import { describe, expect, it, vi } from "vitest";
import { pollMontraTrades } from "@/server/cloud/montra-trades";

const TOKEN = "0x1234567890abcdef1234567890abcdef12345678";
const SENDER = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
const QUOTE_ADDRESS = "0x1111111111111111111111111111111111111111";
const TX_HASH_A = `0x${"a".repeat(64)}`;
const TX_HASH_B = `0x${"b".repeat(64)}`;

function trade(id: string, txHash = TX_HASH_A) {
  return {
    id,
    isBuy: true,
    quoteAmount: "2500000000000000000",
    tokenAmount: "100000000000000000000",
    sender: SENDER,
    txHash,
    block: 123,
    logIndex: 4,
  };
}

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function tokenCard(quote: {
  address?: string;
  symbol?: string;
  decimals?: number;
  usd?: string | number;
} = {}) {
  return {
    poolId: "pool-42",
    quote: {
      address: QUOTE_ADDRESS,
      symbol: "HYPE",
      decimals: 18,
      usd: "1",
      ...quote,
    },
  };
}

type FetchMock = typeof fetch & {
  mock: { calls: [RequestInfo | URL, RequestInit | undefined][] };
};

function fetcherFor(handler: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(new URL(input.toString()), init)) as unknown as FetchMock;
}

describe("pollMontraTrades", () => {
  it("preserves newest-first ordering and returns page and scheduler cursors", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ trades: [trade("newest", TX_HASH_A), trade("older", TX_HASH_B)] })
      : response(tokenCard({ usd: "3.2" })));

    const result = await pollMontraTrades(TOKEN, { limit: 2, fetcher });

    expect(result).toMatchObject({
      poolId: "pool-42",
      quote: { address: QUOTE_ADDRESS, symbol: "HYPE", decimals: 18, usd: 3.2 },
      quoteUsd: 3.2,
    });
    expect(result.trades.map(({ id }) => id)).toEqual(["newest", "older"]);
    expect(result.trades[0]).toMatchObject({
      quoteAmount: "2500000000000000000",
      quoteAmountNormalized: 2.5,
      tokenAmount: "100000000000000000000",
      quoteUsd: 3.2,
      volumeUsd: 8,
      sender: SENDER,
      txHash: TX_HASH_A,
      block: 123,
      logIndex: 4,
    });
    expect(result.cursor).toEqual({
      requestedBefore: null,
      nextBefore: "older",
      latestId: "newest",
      mayHaveMore: true,
    });
    const tradesRequest = fetcher.mock.calls
      .map(([input]) => new URL(input.toString()))
      .find((url) => url.pathname.endsWith("/trades"))!;
    expect(tradesRequest.searchParams.get("before")).toBe("");
    expect(tradesRequest.searchParams.get("limit")).toBe("2");
  });

  it("uses a supplied before cursor and identifies the last page", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ trades: [trade("page-oldest")] })
      : response(tokenCard({ usd: 1 })));

    const result = await pollMontraTrades(TOKEN, { before: "previous-page", limit: 10, fetcher });

    expect(result.cursor).toEqual({
      requestedBefore: "previous-page",
      nextBefore: "page-oldest",
      latestId: "page-oldest",
      mayHaveMore: false,
    });
    const tradesRequest = fetcher.mock.calls
      .map(([input]) => new URL(input.toString()))
      .find((url) => url.pathname.endsWith("/trades"))!;
    expect(tradesRequest.searchParams.get("before")).toBe("previous-page");
  });

  it("normalizes integer quote amounts using the quote asset's decimals", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ trades: [{ ...trade("one-wei"), quoteAmount: "1", tokenAmount: "1" }] })
      : response(tokenCard({ usd: "2" })));

    const result = await pollMontraTrades(TOKEN, { fetcher });

    expect(result.trades[0]).toMatchObject({
      quoteAmount: "1",
      quoteAmountNormalized: 1e-18,
      tokenAmount: "1",
      volumeUsd: 2e-18,
    });
  });

  it("calculates USD volume for quote assets with non-18 decimals and returns pool metadata", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ trades: [{ ...trade("eqtsla"), quoteAmount: "250000000" }] })
      : response(tokenCard({ symbol: "EQTSLA", decimals: 8, usd: "4" })));

    const result = await pollMontraTrades(TOKEN, { fetcher });

    expect(result.poolId).toBe("pool-42");
    expect(result.quote).toEqual({ address: QUOTE_ADDRESS, symbol: "EQTSLA", decimals: 8, usd: 4 });
    expect(result.trades[0]).toMatchObject({
      quoteAmount: "250000000",
      quoteAmountNormalized: 2.5,
      volumeUsd: 10,
    });
  });

  it("rejects malformed addresses and out-of-range options without making requests", async () => {
    const fetcher = fetcherFor(() => response({}));

    await expect(pollMontraTrades("not-an-address", { fetcher }))
      .rejects.toMatchObject({ kind: "input", message: expect.stringMatching(/address/) });
    await expect(pollMontraTrades(TOKEN, { limit: 101, fetcher }))
      .rejects.toMatchObject({ kind: "input", message: expect.stringMatching(/limit/) });
    await expect(pollMontraTrades(TOKEN, { before: "x".repeat(257), fetcher }))
      .rejects.toMatchObject({ kind: "input", message: expect.stringMatching(/cursor/) });
    await expect(pollMontraTrades(TOKEN, { timeoutMs: 15_001, fetcher }))
      .rejects.toMatchObject({ kind: "input", message: expect.stringMatching(/timeout/) });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("surfaces Montra HTTP failures", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ message: "provider unavailable" }, 503)
      : response(tokenCard({ usd: 1 })));

    await expect(pollMontraTrades(TOKEN, { fetcher }))
      .rejects.toMatchObject({
        name: "MontraTradesError",
        kind: "provider",
        message: "Montra trades request failed with HTTP 503.",
      });
  });

  it("rejects non-integer or non-string smallest-unit amounts", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ trades: [{ ...trade("invalid"), quoteAmount: 2.5 }] })
      : response(tokenCard({ usd: 1 })));

    await expect(pollMontraTrades(TOKEN, { fetcher }))
      .rejects.toMatchObject({
        kind: "provider",
        message: expect.stringMatching(/quoteAmount/),
      });
  });

  it("rejects invalid quote metadata instead of using a fallback", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ trades: [trade("quote-check")] })
      : response(tokenCard({ decimals: 256 })));

    await expect(pollMontraTrades(TOKEN, { fetcher }))
      .rejects.toMatchObject({
        kind: "provider",
        message: expect.stringMatching(/quote decimals/),
      });
  });

  it("rejects a non-positive quote USD price", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? response({ trades: [trade("quote-price-check")] })
      : response(tokenCard({ usd: "0" })));

    await expect(pollMontraTrades(TOKEN, { fetcher }))
      .rejects.toMatchObject({
        kind: "provider",
        message: expect.stringMatching(/quote\.usd/),
      });
  });

  it("aborts stalled provider requests at the configured timeout", async () => {
    const fetcher = fetcherFor((_, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));

    await expect(pollMontraTrades(TOKEN, { timeoutMs: 10, fetcher }))
      .rejects.toMatchObject({ kind: "timeout", message: expect.stringMatching(/timed out after 10 ms/) });
  });

  it("rejects oversized provider responses instead of parsing unbounded data", async () => {
    const fetcher = fetcherFor((url) => url.pathname.endsWith("/trades")
      ? new Response(" ".repeat(1_048_577), { status: 200 })
      : response(tokenCard({ usd: 1 })));

    await expect(pollMontraTrades(TOKEN, { fetcher }))
      .rejects.toMatchObject({
        name: "MontraTradesError",
        kind: "provider",
        message: expect.stringMatching(/1048576-byte limit/),
      });
  });
});
