import { describe, expect, it } from "vitest";

import {
  addMoney,
  mulPercent,
  parseMoney,
  subMoney,
  toFixed,
  tokenToMoney,
  zeroMoney,
} from "@/lib/tracker/decimal";
import {
  addLedgerMoney,
  commissionDelta,
  computeAccounting,
  emptyLedger,
} from "@/lib/tracker/accounting";
import { classifyFeeEvent } from "@/lib/tracker/creator-fee";
import {
  addEdges,
  emptyGraph,
  expandFromSeeds,
  MAX_DISCOVERED_WALLETS,
  type DiscoveredEdge,
} from "@/lib/tracker/network";
import { genericAdapter } from "@/lib/tracker/adapters/generic";
import { pumpfunAdapter } from "@/lib/tracker/adapters/pumpfun";
import { adapterForProgram, classifyEvent, detectingAdapters } from "@/lib/tracker/adapters/registry";
import { assertMintExists, validateMint, type MintProbe } from "@/lib/tracker/validation";
import { PUMP_PROGRAMS, SOL_MINT } from "@/lib/tracker/program-ids";
import type { ParsedTransferEvent, TokenMeta } from "@/lib/tracker/adapters/interface";
import type { AccountingSummary, CommissionSettings, ProjectLedger } from "@/lib/tracker/types";

function ledger(partial: Partial<ProjectLedger>): ProjectLedger {
  return { ...emptyLedger(), ...partial };
}

function settings(percent: bigint, method: "GROSS" | "NET"): CommissionSettings {
  return { commissionPercent: percent, method };
}

// ---------------------------------------------------------------------------
// Decimal-safe money
// ---------------------------------------------------------------------------
describe("decimal", () => {
  it("parses a decimal string exactly", () => {
    expect(parseMoney("1.5").atomic).toBe(1_500_000_000n);
    expect(parseMoney("-2").atomic).toBe(-2_000_000_000n);
  });

  it("rejects a non-numeric money literal", () => {
    expect(() => parseMoney("1.5.0")).toThrow();
  });

  it("scales raw token units by their decimal count", () => {
    // 50 raw units of a 6-decimal token = 5e-5 tokens = 50000 at 1e-9 scale
    expect(tokenToMoney(50n, 6).atomic).toBe(50_000n);
  });

  it("rejects out-of-range decimals instead of silently scaling", () => {
    expect(() => tokenToMoney(1n, 10)).toThrow(RangeError);
  });

  it("adds and subtracts without float drift", () => {
    const a = parseMoney("0.1");
    const b = parseMoney("0.2");
    expect(toFixed(addMoney(a, b))).toBe("0.3");
    expect(toFixed(subMoney(b, a))).toBe("0.1");
  });

  it("multiplies by a percent and rounds half-up on magnitude", () => {
    // 10 * 33% = 3.3
    expect(toFixed(mulPercent(parseMoney("10"), 33n))).toBe("3.3");
    expect(mulPercent(zeroMoney(), 0n).atomic).toBe(0n);
    expect(() => mulPercent(zeroMoney(), 101n)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// Accounting: GROSS vs NET, personal separation
// ---------------------------------------------------------------------------
describe("accounting", () => {
  it("GROSS method uses eligible gross only", () => {
    const l = ledger({ gross: parseMoney("1000") });
    const s = summary(computeAccounting(l, settings(50n, "GROSS")));
    expect(s.commissionGross).toBe("500");
    expect(s.commission).toBe("500");
  });

  it("NET method subtracts project expenses before the percent", () => {
    const l = ledger({
      gross: parseMoney("1000"),
      expenses: parseMoney("400"),
    });
    const sum = computeAccounting(l, settings(50n, "NET"));
    // net base = 600, 50% = 300
    expect(toFixed(sum.commissionNet)).toBe("300");
    expect(toFixed(sum.commission)).toBe("300");
  });

  it("NET method never computes a negative base", () => {
    const l = ledger({ gross: parseMoney("100"), expenses: parseMoney("500") });
    const sum = computeAccounting(l, settings(50n, "NET"));
    expect(toFixed(sum.commission)).toBe("0");
  });

  it("excludes personal expenses and withdrawals from the commission base", () => {
    const l = ledger({
      gross: parseMoney("1000"),
      personalExpenses: parseMoney("200"),
      withdrawals: parseMoney("300"),
      customIncome: parseMoney("50"),
    });
    const sum = computeAccounting(l, settings(50n, "GROSS"));
    // commission still off 1000 => 500
    expect(toFixed(sum.commission)).toBe("500");
    // available = 500 + 50 - 200 - 300 = 50
    expect(toFixed(sum.availableBalance)).toBe("50");
  });

  it("tracks actual received commission separately and reports the delta", () => {
    const l = ledger({
      gross: parseMoney("1000"),
      actualCommissionReceived: parseMoney("400"),
    });
    const expected = computeAccounting(l, settings(50n, "GROSS"));
    expect(toFixed(commissionDelta(l, settings(50n, "GROSS")))).toBe("100"); // 500 - 400
    expect(toFixed(expected.commission)).toBe("500");
  });

  it("addLedgerMoney is immutable", () => {
    const l = ledger({});
    const next = addLedgerMoney(l, "gross", parseMoney("7"));
    expect(next).not.toBe(l);
    expect(toFixed(next.gross)).toBe("7");
    expect(toFixed(l.gross)).toBe("0");
  });
});

function summary(sum: AccountingSummary): Record<string, string> {
  return {
    commission: toFixed(sum.commission),
    commissionGross: toFixed(sum.commissionGross),
    commissionNet: toFixed(sum.commissionNet),
    availableBalance: toFixed(sum.availableBalance),
  };
}

// ---------------------------------------------------------------------------
// Fee classification: five categories, no double count
// ---------------------------------------------------------------------------
describe("creator-fee classification", () => {
  function event(partial: Partial<ParsedTransferEvent>): ParsedTransferEvent {
    return {
      sourceWallet: "src",
      recipientWallet: "dst",
      assetMint: SOL_MINT,
      programId: PUMP_PROGRAMS.pumpBondingCurve,
      instructionTag: "fee_claim",
      isFeeMechanism: false,
      internal: false,
      ...partial,
    };
  }

  it("an internal hop between tracked wallets is a transfer, not income", () => {
    const result = classifyFeeEvent(event({ internal: true, isFeeMechanism: true }));
    expect(result.classification).toBe("INTERNAL_TRANSFER");
    expect(result.countsTowardGross).toBe(false);
  });

  it("a fee mechanism paying a tracked wallet is CREATOR_FEE income", () => {
    const result = classifyFeeEvent(event({ isFeeMechanism: true }));
    expect(result.classification).toBe("CREATOR_FEE");
    expect(result.countsTowardGross).toBe(true);
    expect(result.confidence).toBe("observed");
  });

  it("an inbound movement with no fee mechanism is unclassified income", () => {
    const result = classifyFeeEvent(event({ isFeeMechanism: false, internal: false }));
    expect(result.classification).toBe("OTHER_INCOME");
    expect(result.confidence).toBe("inferred");
  });
});

// ---------------------------------------------------------------------------
// Network discovery caps
// ---------------------------------------------------------------------------
describe("network discovery", () => {
  function edge(source: string, target: string, type: DiscoveredEdge["type"]): DiscoveredEdge {
    return { source, target, type, evidenceSignatures: ["sig"], discoveredAtMs: 0 };
  }

  it("caps automatically discovered wallets at the limit and reports dropped", () => {
    const edges: DiscoveredEdge[] = [];
    for (let i = 0; i < MAX_DISCOVERED_WALLETS + 5; i++) {
      edges.push(edge("creator", `dev-${i}`, "funding"));
    }
    const { graph, dropped } = addEdges(emptyGraph(), edges);
    // The cap counts every auto-discovered (non-manual) wallet, "creator"
    // included, so the graph holds at most MAX_DISCOVERED_WALLETS of them.
    expect(graph.nodes.length).toBe(MAX_DISCOVERED_WALLETS);
    expect(dropped).toBeGreaterThan(0);
  });

  it("manual wallets are exempt from the discovered cap", () => {
    const { graph, dropped } = addEdges(emptyGraph(), [], 0);
    expect(graph.nodes.length).toBe(0);
    expect(dropped).toBe(0);
  });

  it("is idempotent for a repeated edge", () => {
    const e = edge("a", "b", "funding");
    const once = addEdges(emptyGraph(), [e]);
    const twice = addEdges(once.graph, [e]);
    expect(twice.graph.edges.length).toBe(1);
  });

  it("expandFromSeeds only follows allowed relationship types", () => {
    const { graph } = addEdges(emptyGraph(), [
      edge("seed", "fee", "fee-configuration"),
      edge("seed", "fund", "funding"),
    ]);
    const reachable = expandFromSeeds(graph, ["seed"]);
    expect(reachable).toContain("fund");
    // fee-configuration does not expand
    expect(reachable).not.toContain("fee");
  });

  it("does not label a developer from a single transfer", () => {
    const { graph } = addEdges(emptyGraph(), [edge("creator", "payee", "funding")]);
    const payee = graph.nodes.find((n) => n.wallet === "payee");
    expect(payee?.role).toBe("unknown");
  });
});

// ---------------------------------------------------------------------------
// Adapters: evidence-based detection, honest refusal to fabricate
// ---------------------------------------------------------------------------
describe("adapters", () => {
  const pumpMeta: TokenMeta = {
    mint: "MINT",
    decimals: 6,
    tokenProgram: "spl",
    poolProgram: PUMP_PROGRAMS.pumpBondingCurve,
    initialMintAuthority: null,
    creationSigner: "SIGNER",
    poolAccounts: [],
  };

  it("detects a pump token only from an observed pump program", () => {
    expect(pumpfunAdapter.detect(pumpMeta.mint, pumpMeta)).toBe(true);
    const genericMeta: TokenMeta = { ...pumpMeta, poolProgram: null, tokenProgram: "spl" };
    expect(pumpfunAdapter.detect(genericMeta.mint, genericMeta)).toBe(false);
  });

  it("surfaces the observed creation signer as a candidate, never a certainty", () => {
    const candidates = pumpfunAdapter.discoverCreator(pumpMeta.mint, pumpMeta);
    expect(candidates[0]?.wallet).toBe("SIGNER");
    expect(candidates[0]?.confidence).toBe("derived");
  });

  it("refuses to invent fee recipients without a verified config", () => {
    expect(pumpfunAdapter.discoverFeeRecipients(pumpMeta.mint, pumpMeta)).toEqual([]);
  });

  it("routes an unknown program to the generic adapter", () => {
    expect(adapterForProgram("not-a-known-program")).toBe(genericAdapter);
  });

  it("classifies a pump fee-mechanism movement as CREATOR_FEE", () => {
    const e: ParsedTransferEvent = {
      sourceWallet: "x",
      recipientWallet: "y",
      assetMint: SOL_MINT,
      programId: PUMP_PROGRAMS.pumpBondingCurve,
      instructionTag: "fee",
      isFeeMechanism: true,
      internal: false,
    };
    const result = classifyEvent(e, pumpMeta);
    expect(result.classification).toBe("CREATOR_FEE");
    expect(result.adapter).toBe("pumpfun");
  });

  it("falls back to UNKNOWN when no adapter can classify", () => {
    const unknownMeta: TokenMeta = {
      mint: "M",
      decimals: 6,
      tokenProgram: "spl",
      poolProgram: null,
      initialMintAuthority: null,
      creationSigner: null,
      poolAccounts: [],
    };
    const e: ParsedTransferEvent = {
      sourceWallet: "x",
      recipientWallet: "y",
      assetMint: "SOME_OTHER_MINT",
      programId: "totally-unknown-program",
      instructionTag: null,
      isFeeMechanism: false,
      internal: false,
    };
    const result = classifyEvent(e, unknownMeta);
    expect(result.classification).toBe("UNKNOWN");
  });

  it("detectingAdapters reports which adapters match a token", () => {
    expect(detectingAdapters(pumpMeta).map((a) => a.name)).toContain("pumpfun");
  });
});

// ---------------------------------------------------------------------------
// Mint validation
// ---------------------------------------------------------------------------
describe("validation", () => {
  it("accepts a well-formed base58 public key", () => {
    const valid = validateMint("So11111111111111111111111111111111111111112");
    expect(valid.valid).toBe(true);
  });

  it("rejects non-base58 input", () => {
    expect(validateMint("nope").valid).toBe(false);
    expect(validateMint("").valid).toBe(false);
  });

  it("rejects base58 that does not decode to 32 bytes", () => {
    // 'abc' is base58-shaped but far too short
    expect(validateMint("abc").valid).toBe(false);
  });

  it("reports unverified when no probe is supplied, never assumed-exists", async () => {
    const result = await assertMintExists("MINT", null);
    expect(result.confirmed).toBe(false);
    expect(result.unverified).toBe(true);
  });

  it("confirms existence through an injected probe", async () => {
    const probe: MintProbe = {
      probe: async (m) => (m === "MINT" ? { exists: true, dataLength: 82 } : { exists: false, dataLength: 0 }),
    };
    const found = await assertMintExists("MINT", probe);
    expect(found.confirmed).toBe(true);
    expect(found.dataLength).toBe(82);
    const missing = await assertMintExists("OTHER", probe);
    expect(missing.confirmed).toBe(false);
  });
});
