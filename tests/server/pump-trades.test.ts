import { PUMP_AMM_PROGRAM_ID, PUMP_PROGRAM_ID, PUMP_SDK, pumpIdl } from "@pump-fun/pump-sdk";
import { Keypair, PublicKey, type VersionedTransactionResponse } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  pollPumpTrades,
  type PumpTradeRpc,
  type PumpTradePollRequest,
} from "@/server/cloud/pump-trades";

const mint = Keypair.generate().publicKey;
const otherMint = Keypair.generate().publicKey;
const trader = Keypair.generate().publicKey;
const wrappedSolMint = "So11111111111111111111111111111111111111112";
const tradeDiscriminator = Buffer.from(
  pumpIdl.events.find((event) => event.name === "TradeEvent")?.discriminator ?? [],
);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function signature(index: number): string {
  return String.fromCharCode(50 + (index % 8)) + "1".repeat(87);
}

function integer(value = 0): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value));
  return buffer;
}

function signedInteger(value = 0): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigInt64LE(BigInt(value));
  return buffer;
}

function boolean(value = false): Buffer {
  return Buffer.from([value ? 1 : 0]);
}

function encodedString(value: string): Buffer {
  const bytes = Buffer.from(value);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bytes.length);
  return Buffer.concat([length, bytes]);
}

function bondingCurveEvent(
  mintKey: PublicKey,
  isBuy: boolean,
  quoteMintKey = new PublicKey(wrappedSolMint),
): Buffer {
  const key = () => Keypair.generate().publicKey.toBuffer();
  const payload = Buffer.concat([
    mintKey.toBuffer(),
    integer(42),
    integer(99),
    boolean(isBuy),
    trader.toBuffer(),
    signedInteger(1_700_000_000),
    integer(),
    integer(),
    integer(),
    integer(),
    key(),
    integer(),
    integer(),
    key(),
    integer(),
    integer(),
    boolean(),
    integer(),
    integer(),
    integer(),
    signedInteger(),
    encodedString("buy"),
    boolean(),
    integer(),
    integer(),
    integer(),
    integer(),
    integer(0),
    quoteMintKey.toBuffer(),
    integer(),
    integer(),
    integer(),
    integer(),
    integer(),
    integer(),
    integer(),
  ]);
  return Buffer.concat([tradeDiscriminator, payload]);
}

function transaction(
  logMessages: string[],
  options: {
    accountKeys?: PublicKey[];
    tokenBalances?: { accountIndex: number; mint: string }[];
    err?: unknown;
  } = {},
): VersionedTransactionResponse {
  const accountKeys = options.accountKeys ?? [];
  return {
    transaction: {
      message: {
        getAccountKeys: () => ({ keySegments: () => [accountKeys] }),
      },
    },
    meta: {
      logMessages,
      err: options.err ?? null,
      preTokenBalances: [],
      postTokenBalances: options.tokenBalances ?? [],
    },
  } as unknown as VersionedTransactionResponse;
}

function rpcFor(
  signatures: string[],
  transactionFor: (signature: string) => VersionedTransactionResponse | null = () => transaction([]),
): PumpTradeRpc {
  return {
    getSignaturesForAddress: vi.fn(async (_address, options) => {
      if (options?.before) {
        return signatures.slice(1).map((value) => ({ signature: value }) as never);
      }
      return signatures.map((value) => ({ signature: value }) as never);
    }),
    getTransaction: vi.fn(async (value) => transactionFor(value)),
  } as unknown as PumpTradeRpc;
}

function request(overrides: Partial<PumpTradePollRequest> = {}): PumpTradePollRequest {
  return {
    mint: mint.toBase58(),
    cursor: {
      initialized: true,
      lastSeenSignature: signature(7),
      throughSignature: null,
      beforeSignature: null,
    },
    ...overrides,
  };
}

describe("pollPumpTrades", () => {
  it("establishes a latest-signature baseline without returning historical trades", async () => {
    const sigs = [signature(0), signature(1)];
    const rpc = rpcFor(sigs);

    const result = await pollPumpTrades(request({ cursor: null }), { rpc });
    expect(result.trades).toEqual([]);
    expect(result.rpcReads).toBe(1);
    expect(result.complete).toBe(true);
    expect(result.cursor).toEqual({
      initialized: true,
      lastSeenSignature: sigs[0],
      throughSignature: null,
      beforeSignature: null,
    });
    expect(rpc.getSignaturesForAddress).toHaveBeenCalledWith(mint, { limit: 1 }, "confirmed");
    expect(rpc.getTransaction).not.toHaveBeenCalled();
  });

  it("marks an empty baseline initialized so later trades are polled normally", async () => {
    const rpc = rpcFor([]);
    const baseline = await pollPumpTrades(request({ cursor: null }), { rpc });
    expect(baseline.cursor).toEqual({
      initialized: true,
      lastSeenSignature: null,
      throughSignature: null,
      beforeSignature: null,
    });

    const laterSignature = signature(5);
    const laterRpc = rpcFor([laterSignature], () => transaction([]));
    const later = await pollPumpTrades(request({ cursor: baseline.cursor }), { rpc: laterRpc });
    expect(later.cursor.lastSeenSignature).toBe(laterSignature);
    expect(laterRpc.getTransaction).toHaveBeenCalledOnce();
  });

  it("resumes a bounded signature window without exceeding the RPC-read cap", async () => {
    const sigs = [signature(0), signature(1), signature(2)];
    const rpc = rpcFor(sigs);
    const baselineSignature = signature(4);
    const cursor = {
      initialized: true,
      lastSeenSignature: baselineSignature,
      throughSignature: null,
      beforeSignature: null,
    };

    const first = await pollPumpTrades(request({ cursor, maxRpcReads: 2, pageSize: 3 }), { rpc });
    expect(first.rpcReads).toBe(2);
    expect(first.complete).toBe(false);
    expect(first.cursor).toEqual({
      initialized: true,
      lastSeenSignature: baselineSignature,
      throughSignature: sigs[0],
      beforeSignature: sigs[0],
    });

    const second = await pollPumpTrades(
      request({ cursor: first.cursor, maxRpcReads: 4, pageSize: 3 }),
      { rpc },
    );
    expect(second.rpcReads).toBeLessThanOrEqual(4);
    expect(second.complete).toBe(true);
    expect(second.cursor).toEqual({
      initialized: true,
      lastSeenSignature: sigs[0],
      throughSignature: null,
      beforeSignature: null,
    });
    expect(rpc.getSignaturesForAddress).toHaveBeenLastCalledWith(
      mint,
      { limit: 3, before: sigs[0], until: baselineSignature },
      "confirmed",
    );
  });

  it("decodes Pump bonding-curve buy/sell events and filters events for other mints", async () => {
    const signatureValue = signature(3);
    const failedSignature = signature(6);
    const logs = [
      `Program ${PUMP_PROGRAM_ID.toBase58()} invoke [1]`,
      `Program data: ${bondingCurveEvent(mint, true, new PublicKey("11111111111111111111111111111111")).toString("base64")}`,
      `Program data: ${bondingCurveEvent(otherMint, false).toString("base64")}`,
      `Program ${PUMP_PROGRAM_ID.toBase58()} success`,
      `Program ${PUMP_AMM_PROGRAM_ID.toBase58()} invoke [1]`,
      `Program data: ${bondingCurveEvent(mint, false).toString("base64")}`,
      `Program ${PUMP_AMM_PROGRAM_ID.toBase58()} success`,
    ];
    const rpc = rpcFor([signatureValue, failedSignature], (value) =>
      transaction(logs, { err: value === failedSignature ? { InstructionError: [0, "Custom"] } : null }),
    );

    const result = await pollPumpTrades(request(), { rpc });
    expect(result.trades).toEqual([
      {
        signature: signatureValue,
        eventIndex: 0,
        mint: mint.toBase58(),
        venue: "pump",
        side: "buy",
        trader: trader.toBase58(),
        quoteMint: wrappedSolMint,
        tokenAmount: "99",
        quoteAmount: "42",
        timestamp: "1700000000",
      },
    ]);
  });

  it("decodes PumpSwap buy/sell events only when token-balance metadata ties them to the mint", async () => {
    const signatureValue = signature(4);
    const baseTokenAccount = Keypair.generate().publicKey;
    const quoteTokenAccount = Keypair.generate().publicKey;
    const discriminatorBuy = Buffer.from([103, 244, 82, 31, 44, 245, 119, 119]);
    const discriminatorSell = Buffer.from([62, 47, 55, 10, 165, 3, 220, 42]);
    const buyEvent = {
      timestamp: { toString: () => "1700000001" },
      baseAmountOut: { toString: () => "200" },
      userQuoteAmountIn: { toString: () => "300" },
      user: trader,
      userBaseTokenAccount: baseTokenAccount,
      userQuoteTokenAccount: quoteTokenAccount,
    };
    const sellEvent = {
      timestamp: { toString: () => "1700000002" },
      baseAmountIn: { toString: () => "400" },
      userQuoteAmountOut: { toString: () => "500" },
      user: trader,
      userBaseTokenAccount: baseTokenAccount,
      userQuoteTokenAccount: quoteTokenAccount,
    };
    vi.spyOn(PUMP_SDK, "decodeBuyEventAmm").mockReturnValue(buyEvent as never);
    vi.spyOn(PUMP_SDK, "decodeSellEventAmm").mockReturnValue(sellEvent as never);
    const logs = [
      `Program ${PUMP_AMM_PROGRAM_ID.toBase58()} invoke [1]`,
      `Program data: ${Buffer.concat([discriminatorBuy, Buffer.alloc(8)]).toString("base64")}`,
      `Program data: ${Buffer.concat([discriminatorSell, Buffer.alloc(8)]).toString("base64")}`,
      `Program ${PUMP_AMM_PROGRAM_ID.toBase58()} success`,
    ];
    const rpc = rpcFor([signatureValue], () =>
      transaction(logs, {
        accountKeys: [baseTokenAccount, quoteTokenAccount],
        tokenBalances: [
          { accountIndex: 0, mint: mint.toBase58() },
          { accountIndex: 1, mint: wrappedSolMint },
        ],
      }),
    );

    const result = await pollPumpTrades(request(), { rpc });
    expect(result.trades.map(({ venue, side, tokenAmount, quoteAmount, quoteMint }) => ({
      venue,
      side,
      tokenAmount,
      quoteAmount,
      quoteMint,
    }))).toEqual([
      { venue: "pumpswap", side: "buy", tokenAmount: "200", quoteAmount: "300", quoteMint: wrappedSolMint },
      { venue: "pumpswap", side: "sell", tokenAmount: "400", quoteAmount: "500", quoteMint: wrappedSolMint },
    ]);

    const unrelatedMintRpc = rpcFor([signatureValue], () =>
      transaction(logs, {
        accountKeys: [baseTokenAccount, quoteTokenAccount],
        tokenBalances: [
          { accountIndex: 0, mint: otherMint.toBase58() },
          { accountIndex: 1, mint: wrappedSolMint },
        ],
      }),
    );
    expect((await pollPumpTrades(request(), { rpc: unrelatedMintRpc })).trades).toEqual([]);
  });

  it("rejects malformed mints, cursors, and read limits before making RPC calls", async () => {
    const rpc = rpcFor([]);
    await expect(pollPumpTrades(request({ mint: "not-a-mint" }), { rpc })).rejects.toThrow(/mint address/);
    await expect(
      pollPumpTrades(
        request({
          cursor: {
            initialized: true,
            lastSeenSignature: "bad",
            throughSignature: null,
            beforeSignature: null,
          },
        }),
        { rpc },
      ),
    ).rejects.toThrow(/lastSeenSignature/);
    await expect(pollPumpTrades(request({ maxRpcReads: 51 }), { rpc })).rejects.toThrow(/maxRpcReads/);
    expect(rpc.getSignaturesForAddress).not.toHaveBeenCalled();
  });

  it("uses only the explicitly unlocked mainnet RPC in production", async () => {
    vi.stubEnv("SOLANA_ALLOW_MAINNET", "false");
    await expect(pollPumpTrades(request())).rejects.toThrow(/Mainnet is locked/);
  });

  it("reports signature and transaction provider failures without disguising them as empty results", async () => {
    const signaturesFailure = {
      getSignaturesForAddress: vi.fn().mockRejectedValue(new Error("provider details")),
      getTransaction: vi.fn(),
    } as unknown as PumpTradeRpc;
    await expect(pollPumpTrades(request(), { rpc: signaturesFailure })).rejects.toThrow(
      "Pump trade RPC provider failed while loading signatures.",
    );

    const transactionFailure = {
      getSignaturesForAddress: vi.fn().mockResolvedValue([{ signature: signature(5) }]),
      getTransaction: vi.fn().mockRejectedValue(new Error("provider details")),
    } as unknown as PumpTradeRpc;
    await expect(pollPumpTrades(request(), { rpc: transactionFailure })).rejects.toThrow(
      "Pump trade RPC provider failed while loading a transaction.",
    );
  });
});
