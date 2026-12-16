/**
 * Generic SPL-adapter. The catch-all: it records a raw source->recipient
 * token movement and reports exactly what it can see. It does not invent
 * creator or fee facts; anything it cannot establish is an empty result with
 * confidence "unknown".
 *
 * For a protocol it does not know about, `classifyRevenue` returns null so the
 * caller falls back to the fee engine's generic handling (UNCLASSIFIED).
 */
import type {
  CreatorCandidate,
  FeeRecipient,
  LaunchPlatform,
  RevenueClassification,
} from "../types";
import { SPL_PROGRAMS } from "../program-ids";
import type {
  ParsedTransferEvent,
  SolanaProgramAdapter,
  TokenMeta,
} from "./interface";

export const genericAdapter: SolanaProgramAdapter = {
  name: "generic-spl",
  supportedProgramIds: [SPL_PROGRAMS.token, SPL_PROGRAMS.associatedToken],

  detect(_mint: string, meta: TokenMeta): boolean {
    // The generic adapter only "knows" a token when we actually observed a
    // transfer event carrying this mint. Without a decode layer feeding
    // events we cannot assert a generic token is SPL — leave that to the
    // caller, which knows the observed program.
    return meta.tokenProgram === "spl";
  },

  discoverCreator(_mint: string, _meta: TokenMeta): CreatorCandidate[] {
    // The generic adapter must not guess. No observed evidence => no candidate.
    // (Never "the mint authority is the creator" without proof of the
    // authority wallet and its intent.)
    return [];
  },

  discoverFeeRecipients(_mint: string, _meta: TokenMeta): FeeRecipient[] {
    return [];
  },

  launchPlatform(_mint: string, _meta: TokenMeta): LaunchPlatform {
    return "generic";
  },

  classifyRevenue(event: ParsedTransferEvent): {
    classification: RevenueClassification;
    evidence: string;
  } | null {
    // Only claim the generic label when the movement went through a program
    // this adapter owns; otherwise hand it back for the fee engine to decide.
    const owned = this.supportedProgramIds.includes(event.programId);
    if (!owned) return null;
    return {
      classification: "UNKNOWN",
      evidence: `raw SPL transfer via ${event.programId} (no protocol fee facts available)`,
    };
  },
};
