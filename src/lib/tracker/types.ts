/**
 * Domain types for the Solana revenue tracker.
 *
 * Design rule: no type here may carry a floating point "money" field.
 * Monetary values are `bigint` (raw on-chain units) or a `string` decimal
 * (decimal-adjusted amount) that the decimal module can parse. USD figures
 * are optional and, when present, are labelled valuations — never the source
 * of truth.
 */
import type { Money } from "./decimal";

/** Launch platform the token was detected on. */
export type LaunchPlatform =
  | "pumpfun"
  | "pumpswap"
  | "raydium"
  | "meteora"
  | "orca"
  | "generic"
  | "unknown";

/**
 * Confidence in a classification. `observed` = read straight from an
 * instruction/event; `derived` = computed from observed facts; `inferred` =
 * heuristic; `unknown` = could not be established.
 */
export type Confidence = "observed" | "derived" | "inferred" | "unknown";

/** Token program the mint is bound to. */
export type TokenProgram = "spl" | "token2022" | "unknown";

/** A discovered, evidence-backed creator candidate. */
export interface CreatorCandidate {
  wallet: string;
  evidence: string; // e.g. "mint authority", "pump.fun launch signer", "funder"
  confidence: Confidence;
}

/** A fee-recipient wallet tied to a token. */
export interface FeeRecipient {
  wallet: string;
  assetMint: string;
  basisPoints?: number; // when the on-chain config carries a bps value
  evidence: string;
  confidence: Confidence;
}

/** The identified token, from POST /api/tokens/analyze. */
export interface TokenProfile {
  mint: string;
  symbol: string;
  decimals: number;
  tokenProgram: TokenProgram;
  creator: CreatorCandidate | null;
  creationSignature: string | null;
  creationTimestampMs: number | null;
  launchPlatform: LaunchPlatform;
  detectionConfidence: Confidence;
  supportedAdapters: string[];
  /** Fee recipients the adapters verified. */
  feeRecipients: FeeRecipient[];
}

/** Wallet node categories for the network graph. */
export type WalletRole =
  | "creator"
  | "fee-recipient"
  | "fee-sharing"
  | "funding"
  | "connected-developer"
  | "manual"
  | "exchange"
  | "unknown";

/** Relationship types (each stored with evidence, never asserted). */
export type RelationshipType =
  | "fee-configuration"
  | "fee-distribution"
  | "funding"
  | "repeated-transfer"
  | "shared-instruction"
  | "manual";

export interface WalletRelationship {
  source: string;
  target: string;
  type: RelationshipType;
  /** Transaction signatures that back the relationship. */
  evidenceSignatures: string[];
  confidence: Confidence;
  discoveredAtMs: number;
  verifiedByUser: boolean;
}

export interface NetworkNode {
  wallet: string;
  role: WalletRole;
  label: string | null;
  excluded: boolean;
}

export interface NetworkGraph {
  nodes: NetworkNode[];
  edges: WalletRelationship[];
}

/**
 * The one-transaction-may-have-many-events rule. A financial event is a
 * specific source->recipient transfer of a specific asset inside one
 * transaction.
 */
export type RevenueClassification =
  | "CREATOR_FEE"
  | "FEE_CLAIM"
  | "FEE_DISTRIBUTION"
  | "TRADING_REVENUE"
  | "OTHER_INCOME"
  | "INTERNAL_TRANSFER"
  | "EXTERNAL_TRANSFER"
  | "WITHDRAWAL"
  | "EXPENSE"
  | "TOKEN_SWAP"
  | "BUY"
  | "SELL"
  | "NETWORK_FEE"
  | "REFUND"
  | "UNKNOWN";

/** The evidence class an event rests on. */
export type EvidenceType = "instruction" | "token-transfer" | "log" | "derived" | "manual";

/** A single, evidence-linked financial event. */
export interface FinancialEvent {
  projectId: string;
  tokenMint: string;
  sourceWallet: string;
  recipientWallet: string;
  assetMint: string;
  /** Raw on-chain integer units. */
  rawAmount: bigint;
  /** Decimal-adjusted amount as a string, e.g. "1.5". */
  decimalAmount: string;
  /** Optional USD valuation; null when unknown. Never the accounting source. */
  usdValue: Money | null;
  signature: string;
  slot: number;
  timestampMs: number | null;
  programId: string;
  classification: RevenueClassification;
  evidenceType: EvidenceType;
  confidence: Confidence;
  decoderVersion: string;
}

export type CommissionMethod = "GROSS" | "NET";

export interface CommissionSettings {
  /** Integer percent, 0..100. */
  commissionPercent: bigint;
  method: CommissionMethod;
}

export interface ProjectLedger {
  /** Eligible gross project earnings. */
  gross: Money;
  /** Eligible project expenses. */
  expenses: Money;
  /** Custom personal income (not part of project commission base). */
  customIncome: Money;
  /** Personal expenses (not part of project commission base). */
  personalExpenses: Money;
  /** Withdrawals (affect available balance only). */
  withdrawals: Money;
  /** Actual commission the user received, tracked separately from computed. */
  actualCommissionReceived: Money;
}

export interface AccountingSummary {
  /** Gross method share: eligible gross * pct. */
  commissionGross: Money;
  /** Net method share: max(0, gross - expenses) * pct. */
  commissionNet: Money;
  /** The configured method's result. */
  commission: Money;
  /** commission + customIncome - personalExpenses - withdrawals. */
  availableBalance: Money;
  netProject: Money;
}
