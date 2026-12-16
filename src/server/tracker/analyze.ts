/**
 * Server-side token analysis for the revenue tracker.
 *
 * HONEST SCOPE. This phase validates the mint shape and runs the adapter
 * registry over the *observed* metadata we are given. It does NOT fetch a
 * live chain here: when no probe is supplied, the profile is returned with
 * `detectionConfidence: "unknown"` and empty creator/fee fields — it never
 * invents a creator wallet or a fee recipient. A live Helius/RPC lookup plugs
 * in through the `MintProbe` / metadata source without changing this shape.
 */
import type {
  CreatorCandidate,
  FeeRecipient,
  LaunchPlatform,
  TokenProfile,
} from "@/lib/tracker/types";
import type { SolanaProgramAdapter, TokenMeta } from "@/lib/tracker/adapters/interface";
import { allAdapters, detectingAdapters } from "@/lib/tracker/adapters/registry";
import {
  assertMintExists,
  type MintExistence,
  type MintProbe,
  validateMint,
} from "@/lib/tracker/validation";
import { programConfigVersionText } from "@/lib/tracker/program-ids";

export interface AnalyzeInput {
  /** Base58 mint to analyze. */
  mint: string;
  /** Token program observed for this mint. */
  tokenProgram: "spl" | "token2022" | "unknown";
  /** A pool/bonding-curve program id observed on this mint, if any. */
  poolProgram: string | null;
  /** Signer of the mint-creation tx, when observed. */
  creationSigner: string | null;
  /** Decimals, when known. */
  decimals: number;
  /** Optional live existence probe; null means unverified. */
  probe?: MintProbe | null;
}

export interface AnalyzeResult {
  profile: TokenProfile;
  existence: MintExistence;
  decoderVersion: string;
}

export async function analyzeToken(input: AnalyzeInput): Promise<AnalyzeResult> {
  const validated = validateMint(input.mint);
  const mint = validated.valid ? validated.normalized! : input.mint;

  const existence = await assertMintExists(mint, input.probe ?? null);

  const meta: TokenMeta = {
    mint,
    decimals: input.decimals,
    tokenProgram: input.tokenProgram,
    poolProgram: input.poolProgram,
    initialMintAuthority: null,
    creationSigner: input.creationSigner,
    poolAccounts: [],
  };

  const matched = detectingAdapters(meta);
  const generic = allAdapters().at(-1);
  const launchPlatform: LaunchPlatform =
    matched.length > 0 && matched[0] !== generic
      ? matched[0].launchPlatform(mint, meta)
      : "unknown";

  const profile: TokenProfile = {
    mint,
    symbol: "", // Symbol comes from the live metadata source; not invented here.
    decimals: input.decimals,
    tokenProgram: input.tokenProgram,
    creator: pickCreator(matched, meta),
    creationSignature: null,
    creationTimestampMs: null,
    launchPlatform,
    detectionConfidence: existence.confirmed ? "derived" : "unknown",
    supportedAdapters: matched.map((a) => a.name),
    feeRecipients: feeRecipientsFor(matched, meta),
  };

  return { profile, existence, decoderVersion: programConfigVersionText() };
}

/** The strongest creator candidate the adapters surface, or null. */
function pickCreator(adapters: readonly SolanaProgramAdapter[], meta: TokenMeta): CreatorCandidate | null {
  for (const adapter of adapters) {
    const candidates = adapter.discoverCreator(meta.mint, meta);
    if (candidates.length > 0) return candidates[0];
  }
  return null;
}

/** Every fee recipient the matched adapters verified. */
function feeRecipientsFor(adapters: readonly SolanaProgramAdapter[], meta: TokenMeta): FeeRecipient[] {
  const out: FeeRecipient[] = [];
  for (const adapter of adapters) {
    out.push(...adapter.discoverFeeRecipients(meta.mint, meta));
  }
  return out;
}
