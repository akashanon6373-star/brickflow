/**
 * Creator-fee engine. Given a parsed source->recipient asset movement, assign
 * one of the five fee categories from the spec:
 *
 *   A. ESTIMATED_FEE        — fees the protocol says it generated (not yet claimed)
 *   B. FEE_CLAIMED          — the developer invoked a claim; fees moved to them
 *   C. FEE_RECEIVED         — a fee payment landed in a tracked wallet
 *   D. FEE_TRANSFERRED      — fees moved from one tracked wallet to another
 *   E. UNCLASSIFIED_INCOME  — money in, reason not yet established
 *
 * The engine is pure: it decides the *category* and the *classification label*;
 * it never reads the chain. `internal` (both endpoints in the tracked network)
 * is handled so a single internal transfer is never counted as two incomes.
 */
import type { ParsedTransferEvent } from "./adapters/interface";
import type {
  Confidence,
  EvidenceType,
  RevenueClassification,
} from "./types";

export type FeeCategory = "ESTIMATED_FEE" | "FEE_CLAIMED" | "FEE_RECEIVED" | "FEE_TRANSFERRED" | "UNCLASSIFIED_INCOME";

export interface FeeClassification {
  category: FeeCategory;
  classification: RevenueClassification;
  /** Whether this event adds to the developer's gross income. */
  countsTowardGross: boolean;
  confidence: Confidence;
  evidence: string;
}

export function classifyFeeEvent(event: ParsedTransferEvent): FeeClassification {
  // An internal hop between two tracked wallets is a transfer, never new income.
  // Counting it would double-count the same dollars on each endpoint.
  if (event.internal) {
    return {
      category: "FEE_TRANSFERRED",
      classification: "INTERNAL_TRANSFER",
      countsTowardGross: false,
      confidence: "derived",
      evidence: "both source and recipient are in the tracked developer network",
    };
  }

  if (!event.isFeeMechanism) {
    return {
      category: "UNCLASSIFIED_INCOME",
      classification: "OTHER_INCOME",
      countsTowardGross: true,
      confidence: "inferred",
      evidence: "inbound asset movement with no identified fee mechanism",
    };
  }

  // A fee mechanism moving money to a tracked wallet is a receipt.
  return {
    category: "FEE_RECEIVED",
    classification: "CREATOR_FEE",
    countsTowardGross: true,
    confidence: "observed",
    evidence: `protocol fee mechanism (tag=${event.instructionTag ?? "unknown"}) paid ${event.assetMint}`,
  };
}

/** Evidence type for a fee classification. */
export function feeEvidenceType(event: ParsedTransferEvent): EvidenceType {
  if (event.instructionTag) return "instruction";
  return "token-transfer";
}
