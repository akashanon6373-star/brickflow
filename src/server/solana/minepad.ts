import { fail } from "../http";

const MINEPAD_API = "https://www.minepad.site/api/v1";
export const MINEPAD_LAUNCH_FEE_WARNING = "Minepad charges a one-time 0.042 SOL launch fee, separate from network fees.";

export interface MinepadLaunchInput {
  tokenName: string;
  tokenSymbol: string;
  /** Square logo as a data URL; Minepad takes the image inline, no separate upload step. */
  tokenLogo: string;
  description: string;
  twitter?: string;
  website?: string;
  /** SOL the creator buys at launch, 0 to 5. */
  devBuySol?: number;
  userWallet: string;
}

export interface MinepadLaunchResult {
  mint: string;
  /** Unsigned transactions, in the order they must be signed and sent. */
  poolTxs: string[];
}

async function post(path: string, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${MINEPAD_API}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    fail(502, `Minepad request failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    fail(502, "Minepad returned an unreadable response.");
  }
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : response.statusText;
    fail(502, `Minepad rejected the request: ${message}`);
  }
  return data;
}

/** Calls Minepad's hosted launchpad API to build the unsigned transactions for a new coin. */
export async function minepadLaunch(input: MinepadLaunchInput): Promise<MinepadLaunchResult> {
  const data = await post("/launch", { ...input, acceptedTerms: true });
  const mint = typeof data === "object" && data !== null && "mint" in data ? (data as { mint: unknown }).mint : undefined;
  const poolTxs = typeof data === "object" && data !== null && "poolTxs" in data ? (data as { poolTxs: unknown }).poolTxs : undefined;
  if (typeof mint !== "string" || !Array.isArray(poolTxs) || poolTxs.length === 0 || poolTxs.some((tx) => typeof tx !== "string")) {
    fail(502, "Minepad did not return the expected mint and transactions.");
  }
  return { mint, poolTxs: poolTxs as string[] };
}

/** Hands a wallet-signed transaction to Minepad to broadcast and confirm. */
export async function minepadSend(signedTransactionBase64: string): Promise<void> {
  await post("/send", { signedTransaction: signedTransactionBase64 });
}

export const minepadTokenUrl = (mint: string) => `https://www.minepad.site/token/${mint}`;
