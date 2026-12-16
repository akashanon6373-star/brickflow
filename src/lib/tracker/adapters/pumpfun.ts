/**
 * Pump.fun adapter (v2/v3).
 *
 * HONEST SCOPE. Pump.fun's creator-fee math (fee claim, fee distribution, the
 * 12% virtual-market-maker mechanics, post-graduation PumpSwap routing) lives
 * in the on-chain state layout and instruction discriminators of the
 * `PUMP_PROGRAMS.pumpBondingCurve` program. Decoding those correctly requires
 * the current official program source / IDL, which has to be re-verified
 * before any revenue figure is trusted — see `program-ids.ts` note and the
 * SECURITY/ARCHITECTURE docs.
 *
 * Until that decode layer exists, this adapter only surfaces what the
 * evidence actually gives it:
 *   - `detect`: true when an observed pool/bonding-curve program is a Pump
 *     program (never guessed from a symbol or a pool account alone).
 *   - `discoverCreator`: the launch-creation signer, when we observed it.
 *   - fee recipients: none, unless the decode layer supplies a verified
 *     on-chain config row — it refuses to invent fee figures.
 *
 * No instruction layout is fabricated here.
 */
import { PUMP_PROGRAMS, pumpProgramIds } from "../program-ids";
import type {
  CreatorCandidate,
  FeeRecipient,
  LaunchPlatform,
  RevenueClassification,
} from "../types";
import type {
  ParsedTransferEvent,
  SolanaProgramAdapter,
  TokenMeta,
} from "./interface";

const PUMP_IDS = new Set<string>(pumpProgramIds());

export const pumpfunAdapter: SolanaProgramAdapter = {
  name: "pumpfun",
  supportedProgramIds: [PUMP_PROGRAMS.pumpBondingCurve, PUMP_PROGRAMS.pumpSwap],

  detect(_mint: string, meta: TokenMeta): boolean {
    // Evidence-based: an observed pool/bonding-curve program that is a Pump
    // program. Absent that observation we do not claim the platform.
    return meta.poolProgram !== null && PUMP_IDS.has(meta.poolProgram);
  },

  discoverCreator(mint: string, meta: TokenMeta): CreatorCandidate[] {
    const candidates: CreatorCandidate[] = [];
    // The observed creation signer is the strongest available creator signal
    // for a pump.fun launch. It is a candidate, not a certainty — other
    // evidence (fee config, funding) may point elsewhere.
    if (meta.creationSigner) {
      candidates.push({
        wallet: meta.creationSigner,
        evidence: "pump.fun launch-creation signer",
        confidence: "derived",
      });
    }
    void mint;
    return candidates;
  },

  discoverFeeRecipients(_mint: string, _meta: TokenMeta): FeeRecipient[] {
    // Refuse to fabricate. Without a verified fee-configuration decode there
    // are no confirmed recipients.
    return [];
  },

  launchPlatform(_mint: string, _meta: TokenMeta): LaunchPlatform {
    return "pumpfun";
  },

  classifyRevenue(event: ParsedTransferEvent): {
    classification: RevenueClassification;
    evidence: string;
  } | null {
    // Only claim a classification when the movement went through a Pump
    // program AND we identified it as a fee mechanism. Everything else hands
    // off so the fee engine can mark it unclassified rather than guessed.
    if (!PUMP_IDS.has(event.programId)) return null;
    if (event.isFeeMechanism) {
      return {
        classification: "CREATOR_FEE",
        evidence: `pump.fun fee mechanism (tag=${event.instructionTag ?? "unknown"}) paid ${event.assetMint}`,
      };
    }
    return null;
  },
};
