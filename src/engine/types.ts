export type ValueType = "number" | "string" | "boolean" | "any";

export type Category = "event" | "logic" | "data" | "agent" | "crypto" | "action";

/**
 * event: starts a stack, nothing above it.
 * statement: snaps above and below.
 * cap: ends a stack, nothing below it.
 * value: fits into a typed socket.
 */
export type Shape = "event" | "statement" | "cap" | "value";

export type FieldValue = string | number | boolean;

export interface FieldDef {
  name: string;
  kind: "text" | "number" | "select" | "boolean";
  default: FieldValue;
  options?: readonly string[];
  min?: number;
  max?: number;
  /** Text fields are required (non-empty) unless marked optional. */
  optional?: boolean;
}

export interface InputDef {
  name: string;
  type: ValueType;
  optional?: boolean;
}

export interface BrickDef {
  type: string;
  category: Category;
  shape: Shape;
  label: string;
  description: string;
  fields: readonly FieldDef[];
  inputs: readonly InputDef[];
  slots: readonly string[];
  /** Only for value bricks. */
  output?: ValueType;
}

export interface Block {
  id: string;
  type: string;
  fields: Record<string, FieldValue>;
  inputs: Record<string, string | null>;
  slots: Record<string, string | null>;
  next: string | null;
  disabled?: boolean;
}

export interface RootRef {
  id: string;
  x: number;
  y: number;
}

/** A flat map of blocks plus positioned root stacks. All edits are pure functions. */
export interface Workspace {
  blocks: Record<string, Block>;
  roots: RootRef[];
}

export type EventType = "buy" | "sell" | "volume" | "holders" | "timer" | "webhook" | "manual";

export interface ProgramEvent {
  type: EventType;
  token?: string;
  amountUsd?: number;
  price?: number;
  wallet?: string;
  volume?: number;
  previousVolume?: number;
  holders?: number;
  previousHolders?: number;
  /** Webhook or manual trigger name. */
  name?: string;
  /** When set, only this event brick may match (used by schedulers). */
  blockId?: string;
  /** Stable transaction or trade id used to prevent duplicate live proposals. */
  sourceId?: string;
  payload?: Record<string, FieldValue>;
  simulated?: boolean;
}

export type Value = string | number | boolean | null;

export interface TokenStats {
  symbol: string;
  price: number | null;
  volume24h: number | null;
  holders: number | null;
  liquidity: number | null;
  marketCap: number | null;
  /** True when the numbers are fictional sample data. */
  demo: boolean;
}

export interface Services {
  market: { getToken(symbol: string): Promise<TokenStats> };
  ai: { text(prompt: string): Promise<{ text: string; demo: boolean }> };
  webhooks: {
    send(url: string, body: string): Promise<{ delivered: boolean; simulated: boolean; status?: number }>;
  };
  memory: {
    get(agent: string, key: string): Promise<Value>;
    set(agent: string, key: string, value: Value): Promise<void>;
  };
  now(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

export interface Limits {
  maxSteps: number;
  timeoutMs: number;
  maxRepeat: number;
  maxWaitMs: number;
  maxBlocks: number;
  maxDepth: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxSteps: 2000,
  timeoutMs: 30_000,
  maxRepeat: 100,
  maxWaitMs: 10_000,
  maxBlocks: 300,
  maxDepth: 12,
};

export interface RunSettings {
  /** What the "program is enabled" brick reports. */
  enabled: boolean;
  /** "Prepare transaction" previews above this amount fail. */
  previewLimitUsd: number;
  /** "Propose SOL transfer" above this amount fails and no proposal is created. */
  transferLimitSol: number;
  instantWaits: boolean;
  /** Cloud runs refuse to act on demo market data. */
  liveDataOnly: boolean;
}

export const DEFAULT_SETTINGS: RunSettings = {
  enabled: true,
  previewLimitUsd: 100,
  transferLimitSol: 0.05,
  instantWaits: false,
  liveDataOnly: false,
};

export type Effect =
  | { kind: "feed"; blockId: string; text: string }
  | { kind: "alert"; blockId: string; level: string; text: string }
  | { kind: "task"; blockId: string; title: string }
  | { kind: "notify"; blockId: string; text: string }
  | { kind: "log"; blockId: string; text: string }
  | { kind: "record"; blockId: string; status: string; note: string }
  | { kind: "webhook"; blockId: string; url: string; delivered: boolean; simulated: boolean }
  | { kind: "tx-preview"; blockId: string; side: "buy" | "sell"; token: string; usd: number }
  | { kind: "trade-proposal"; blockId: string; chain: "solana" | "elysium"; side: "buy" | "sell"; token: string; usd: number; sourceId: string }
  | { kind: "transfer-proposal"; blockId: string; to: string; sol: number; memo: string }
  | { kind: "agent"; blockId: string; name: string; role: string }
  | { kind: "decision"; blockId: string; agent: string; decision: string; reason: string };

export interface Step {
  blockId: string;
  type: string;
  status: "executed" | "skipped" | "failed";
  output?: Value;
  error?: string;
}

export type Outcome = "success" | "failure" | "no-match" | "timeout" | "stopped" | "invalid";

export interface Issue {
  blockId: string | null;
  code: string;
  severity: "error" | "warning";
  message: string;
}

export interface Receipt {
  runId: string;
  programVersion: number;
  programHash: string;
  trigger: ProgramEvent;
  startedAt: number;
  finishedAt: number;
  outcome: Outcome;
  steps: Step[];
  effects: Effect[];
  variables: Record<string, Value>;
  issues: Issue[];
  error?: { blockId: string | null; message: string };
  /** True if any AI text or market number used in this run was demo data. */
  usedDemoData: boolean;
}
