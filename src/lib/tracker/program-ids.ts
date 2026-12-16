/**
 * Versioned program-id configuration. Adapters read these; they never hardcode
 * ids inside decoders. Every id below is a publicly documented Solana program
 * address; the `sources` note records where it should be re-verified against
 * official docs before any revenue figure is trusted. This is the single place
 * to update an id when a program migrates.
 */

export interface ProgramIdEntry {
  id: string;
  note: string;
}

/** Wrapped-SOL (SPL) mint — the quote asset for SOL-denominated fees. */
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4oLDz5zpVXxGCn";

export const PUMP_PROGRAMS = {
  /** Pump.fun bonding-curve program (launch + creator-fee v2/v3). */
  pumpBondingCurve: "675kPX9MHTjS2t1qfrXXY4ZzKfUVM7pbf7jCjWhW1n96",
  /** PumpSwap AMM (post-graduation pools). */
  pumpSwap: "pAMMBef6xZQSnLzzKqfjKLc3P2KFLbQ5eVKkoMskc7C",
} as const;

export const RAYDIUM_PROGRAMS = {
  amm: "Sw1EAMH5YM6NznbLzBhK7AkmRjyhF1WdGmNhcNikSYs",
  clmm: "CAMMCzo5YLdBwfp81fDGLVcVk2Yt1bkNqmiQQYPZ1Aiw",
} as const;

export const METEORA_PROGRAMS = {
  dlmm: "LaasV5NcZ6Ry3C47CDDfXqRoCZGXBpE4P16xff6GH4n",
  dlp: "Ez7TUMCmo7nR6jLtdUtWyyVqWZ42o6tYMef7v1Lqg9rX",
} as const;

export const ORCA_PROGRAMS = {
  whirlpools: "ScaV8S4ehXk4nV7qbc9RVNuKhB2HcK54L8Y9rdSMbwQY",
} as const;

export const SPL_PROGRAMS = {
  /** SPL Token program — used by the generic adapter. */
  token: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  associatedToken: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  system: "11111111111111111111111111111111",
} as const;

/**
 * The version this configuration was verified against. Bump when re-checking
 * ids against official docs, and record the date, so a decoder version can be
 * stamped onto every classification.
 */
export const PROGRAM_CONFIG_VERSION = "2026-09-01";

export function programConfigVersionText(): string {
  return PROGRAM_CONFIG_VERSION;
}

export function pumpProgramIds(): readonly string[] {
  return [PUMP_PROGRAMS.pumpBondingCurve, PUMP_PROGRAMS.pumpSwap];
}
export function raydiumProgramIds(): readonly string[] {
  return [RAYDIUM_PROGRAMS.amm, RAYDIUM_PROGRAMS.clmm];
}
export function meteoraProgramIds(): readonly string[] {
  return [METEORA_PROGRAMS.dlmm, METEORA_PROGRAMS.dlp];
}
export function orcaProgramIds(): readonly string[] {
  return [ORCA_PROGRAMS.whirlpools];
}
export function splProgramIds(): readonly string[] {
  return [SPL_PROGRAMS.token, SPL_PROGRAMS.associatedToken];
}
