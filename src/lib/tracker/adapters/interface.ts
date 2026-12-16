/**
 * The adapter contract. Every program adapter implements this so the tracker
 * can detect tokens, discover fee configuration, and classify revenue without
 * knowing which protocol it is dealing with.
 *
 * Adapters must not invent data: a result that cannot be established returns
 * an empty/fallback value with `confidence: "unknown"` and an explanation in
 * the relevant field. Unsupported programs fall back to the generic adapter,
 * which records the raw transaction and classifies as UNKNOWN.
 */
import type {
  CreatorCandidate,
  FeeRecipient,
  LaunchPlatform,
  RevenueClassification,
  TokenProgram,
} from "../types";

/** A program adapter for a Solana token revenue protocol. */
export interface SolanaProgramAdapter {
  /** Human adapter name, e.g. "pumpfun", "raydium". */
  readonly name: string;
  /**
   * The Solana program ids this adapter handles, in base58. These live in
   * versioned config, never inline literals in decoders.
   */
  readonly supportedProgramIds: readonly string[];

  /** True when `mint` is a token this adapter's programs manage. */
  detect(mint: string, meta: TokenMeta): boolean;

  /** Identify the creator where the evidence supports it. */
  discoverCreator(mint: string, meta: TokenMeta): CreatorCandidate[];

  /** Find verified creator-fee recipients. */
  discoverFeeRecipients(mint: string, meta: TokenMeta): FeeRecipient[];

  /** Best-effort launch platform. */
  launchPlatform(mint: string, meta: TokenMeta): LaunchPlatform;

  /**
   * Classify a financial event. Returns `null` when the adapter cannot
   * classify it and it should fall through to the generic adapter.
   */
  classifyRevenue(
    event: ParsedTransferEvent,
  ): { classification: RevenueClassification; evidence: string } | null;
}

/** Minimal token metadata an adapter may rely on. */
export interface TokenMeta {
  mint: string;
  decimals: number;
  /** Which token program the mint is bound to (when observed). */
  tokenProgram: TokenProgram;
  /**
   * A pool or bonding-curve program id observed on this mint, when any.
   * Adapters use it as detection evidence rather than guessing the platform.
   */
  poolProgram: string | null;
  /** The wallet that initialized the mint account (when known). */
  initialMintAuthority: string | null;
  /** Signer of the mint-creation transaction (when known). */
  creationSigner: string | null;
  /** Pool / bonding-curve account ids relevant to this mint. */
  poolAccounts: string[];
}

/**
 * A parsed, source->recipient asset movement inside one transaction, with the
 * evidence a classification rests on. Built by the decode layer from raw
 * inner instructions / token transfers / logs.
 */
export interface ParsedTransferEvent {
  sourceWallet: string;
  recipientWallet: string;
  assetMint: string;
  /** Program that emitted the movement. */
  programId: string;
  /** The instruction tag / discriminator, if one was identified. */
  instructionTag: string | null;
  /** True when the movement came from a protocol fee/claim mechanism. */
  isFeeMechanism: boolean;
  /** True when source and recipient are both in the tracked developer network. */
  internal: boolean;
}
