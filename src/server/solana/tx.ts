import bs58 from "bs58";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
  type Connection,
  type TransactionInstruction,
} from "@solana/web3.js";
import { fail } from "../http";
import { getConnection, getSolanaConfig, resolveCluster, requireIntentSecret, type SolanaConfig } from "./config";
import { hashMessage, INTENT_TTL_MS, openIntent, sealIntent, verifySigned, type IntentBody, type LaunchMeta, type NonceStore } from "./intent";
import { minepadLaunch, minepadSend, minepadTokenUrl } from "./minepad";

export interface Simulation {
  ok: boolean;
  error: string | null;
  logs: string[];
  unitsConsumed: number | null;
}

export interface Prepared {
  transaction: string | null;
  intent: string | null;
  expiresInSeconds: number;
  simulation: Simulation;
  review: Record<string, string | number | boolean | null>;
  warnings: string[];
}

function publicKey(value: unknown, what: string): PublicKey {
  try {
    if (typeof value !== "string") throw new Error();
    return new PublicKey(value);
  } catch {
    fail(400, `"${what}" is not a valid Solana address.`);
  }
}

const sol = (lamports: number) => lamports / LAMPORTS_PER_SOL;

async function finish(
  connection: Connection,
  config: SolanaConfig,
  payer: PublicKey,
  instructions: TransactionInstruction[],
  signers: Keypair[],
  body: IntentBody,
  review: Prepared["review"],
  warnings: string[],
  spendLamports: number,
): Promise<Prepared> {
  const secret = requireIntentSecret(config);
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const transaction = new Transaction({ feePayer: payer, recentBlockhash: blockhash }).add(...instructions);
  if (signers.length > 0) transaction.partialSign(...signers);

  const message = transaction.compileMessage();
  const [fee, balance, simulated] = await Promise.all([
    connection.getFeeForMessage(message, "confirmed"),
    connection.getBalance(payer, "confirmed"),
    connection.simulateTransaction(new VersionedTransaction(message), { sigVerify: false, commitment: "confirmed" }),
  ]);
  const feeLamports = fee.value ?? 5000 * transaction.signatures.length;
  const simulation: Simulation = {
    ok: simulated.value.err === null,
    error: simulated.value.err === null ? null : JSON.stringify(simulated.value.err),
    logs: simulated.value.logs ?? [],
    unitsConsumed: simulated.value.unitsConsumed ?? null,
  };
  if (balance < spendLamports + feeLamports) {
    warnings.push(`This wallet has ${sol(balance)} SOL but needs about ${sol(spendLamports + feeLamports)} SOL.`);
  }
  if (config.cluster === "mainnet-beta") warnings.unshift("This uses real SOL on mainnet and cannot be undone.");

  return {
    transaction: simulation.ok
      ? transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64")
      : null,
    intent: simulation.ok ? sealIntent(transaction.serializeMessage(), config.cluster, body, secret) : null,
    expiresInSeconds: INTENT_TTL_MS / 1000,
    simulation,
    review: { network: config.cluster, ...review, feeSol: sol(feeLamports), balanceSol: sol(balance) },
    warnings,
  };
}

/**
 * Like `finish`, but for a transaction a third party (Minepad) already fully built. Nothing is
 * added or signed here; the transaction's existing instructions and any signatures already
 * baked in by that party pass through untouched. Only the wallet's own signature is still missing.
 */
async function finishExternal(
  connection: Connection,
  config: SolanaConfig,
  payer: PublicKey,
  transaction: Transaction,
  body: IntentBody,
  review: Prepared["review"],
  warnings: string[],
): Promise<Prepared> {
  const secret = requireIntentSecret(config);
  const message = transaction.compileMessage();
  const [fee, balance, simulated] = await Promise.all([
    connection.getFeeForMessage(message, "confirmed"),
    connection.getBalance(payer, "confirmed"),
    connection.simulateTransaction(new VersionedTransaction(message), { sigVerify: false, commitment: "confirmed" }),
  ]);
  const feeLamports = fee.value ?? 5000;
  const simulation: Simulation = {
    ok: simulated.value.err === null,
    error: simulated.value.err === null ? null : JSON.stringify(simulated.value.err),
    logs: simulated.value.logs ?? [],
    unitsConsumed: simulated.value.unitsConsumed ?? null,
  };
  if (balance < feeLamports) {
    warnings.push(`This wallet has ${sol(balance)} SOL, which may not cover network fees.`);
  }
  if (config.cluster === "mainnet-beta") warnings.unshift("This uses real SOL on mainnet and cannot be undone.");

  return {
    transaction: simulation.ok
      ? transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64")
      : null,
    intent: simulation.ok ? sealIntent(transaction.serializeMessage(), config.cluster, body, secret) : null,
    expiresInSeconds: INTENT_TTL_MS / 1000,
    simulation,
    review: { network: config.cluster, ...review, feeSol: sol(feeLamports), balanceSol: sol(balance) },
    warnings,
  };
}

export async function prepareTransfer(input: { from: unknown; to: unknown; sol: unknown; cluster?: unknown }): Promise<Prepared> {
  // Transfers work on any configured network, so a user-picked dev/test cluster is honoured.
  // Mainnet is still gated behind the two-setting lock inside resolveCluster.
  const config = resolveCluster(input.cluster);
  const connection = await getConnection(config);
  const from = publicKey(input.from, "from");
  const to = publicKey(input.to, "to");
  const amount = typeof input.sol === "number" ? input.sol : NaN;
  if (!Number.isFinite(amount) || amount <= 0) fail(400, '"sol" must be a number above zero.');
  if (amount > config.maxTxSol) fail(400, `${amount} SOL is above the server limit of ${config.maxTxSol} SOL per transfer.`);
  if (from.equals(to)) fail(400, "The sender and the destination are the same wallet.");
  const lamports = Math.round(amount * LAMPORTS_PER_SOL);

  const warnings: string[] = [];
  const destination = await connection.getAccountInfo(to, "confirmed");
  if (!destination) warnings.push("The destination wallet has never been used. Check the address carefully.");
  else if (!destination.owner.equals(SystemProgram.programId)) {
    fail(400, "The destination is not a wallet address (it belongs to a program).");
  }

  return finish(
    connection,
    config,
    from,
    [SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports })],
    [],
    { kind: "transfer", meta: { from: from.toBase58(), to: to.toBase58(), lamports } },
    { from: from.toBase58(), to: to.toBase58(), amountSol: amount },
    warnings,
    lamports,
  );
}

export interface LaunchInput {
  payer: unknown;
  name: unknown;
  symbol: unknown;
  /** Square logo as a data URL (e.g. from a FileReader); Minepad takes it inline, no pre-upload step. */
  tokenLogo: unknown;
  description?: unknown;
  twitter?: unknown;
  website?: unknown;
  /** Optional SOL the creator buys at launch, 0 to 5. */
  devBuySol?: unknown;
}

export interface LaunchPrepared {
  mint: string;
  /** One `Prepared` per Minepad transaction, in the order they must be signed and sent. */
  transactions: Prepared[];
}

/**
 * Calls Minepad's launchpad API to build the coin's unsigned transactions, then seals each one
 * for the connected wallet to review and sign. Minepad only deploys on mainnet-beta, so the
 * launch is always sealed for mainnet regardless of the configured default cluster.
 */
export async function prepareLaunch(input: LaunchInput): Promise<LaunchPrepared> {
  const config = resolveCluster("mainnet-beta");
  const connection = await getConnection(config);
  const payer = publicKey(input.payer, "payer");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const symbol = typeof input.symbol === "string" ? input.symbol.trim() : "";
  const tokenLogo = typeof input.tokenLogo === "string" ? input.tokenLogo : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const twitter = typeof input.twitter === "string" ? input.twitter.trim() : "";
  const website = typeof input.website === "string" ? input.website.trim() : "";
  const devBuySol = typeof input.devBuySol === "number" && Number.isFinite(input.devBuySol) ? input.devBuySol : 0;

  if (name.length < 1 || name.length > 32) fail(400, "The name must be 1 to 32 characters.");
  if (!/^[A-Za-z0-9]{1,13}$/.test(symbol)) fail(400, "The Minepad ticker must be 1 to 13 letters or numbers.");
  if (!/^data:image\/(png|jpe?g|gif|webp);base64,/.test(tokenLogo)) fail(400, "Choose a square token logo image (PNG, JPG, GIF or WebP).");
  if (tokenLogo.length > 4_200_000) fail(400, "The token logo must be about 3 MB or smaller.");
  if (description.length > 1000) fail(400, "The description is too long.");
  if (devBuySol < 0 || devBuySol > 5) fail(400, '"devBuySol" must be 0 to 5 SOL.');

  const { mint, poolTxs } = await minepadLaunch({
    tokenName: name,
    tokenSymbol: symbol,
    tokenLogo,
    description,
    ...(twitter ? { twitter } : {}),
    ...(website ? { website } : {}),
    ...(devBuySol > 0 ? { devBuySol } : {}),
    userWallet: payer.toBase58(),
  });

  const meta: LaunchMeta = { platform: "minepad", payer: payer.toBase58(), mint, name, symbol };
  const baseWarnings = [
    "Minepad sets the token supply and bonding-curve terms. Review every step below before signing.",
    "Your wallet signs locally in your browser; BrickFlow never sees its secret key.",
    "Creating a token may be regulated where you live. Check your local laws; this is not legal advice.",
  ];

  const transactions: Prepared[] = [];
  for (const [index, encoded] of poolTxs.entries()) {
    let transaction: Transaction;
    try {
      transaction = Transaction.from(Buffer.from(encoded, "base64"));
    } catch {
      fail(502, "Minepad returned a transaction that could not be read.");
    }
    transactions.push(
      await finishExternal(
        connection,
        config,
        payer,
        transaction,
        { kind: "launch", meta },
        {
          platform: "Minepad",
          network: config.cluster,
          step: `${index + 1} of ${poolTxs.length}`,
          name,
          symbol,
          mintAddress: mint,
          initialBuy: devBuySol > 0 ? `${devBuySol} SOL` : "None",
        },
        index === 0 ? baseWarnings : [],
      ),
    );
  }

  return { mint, transactions };
}

export async function submitSigned(input: { signedTransaction: string; intent: string }, nonces: NonceStore) {
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  const verified = await verifySigned(input.signedTransaction, input.intent, {
    secret: requireIntentSecret(config),
    cluster: config.cluster,
    nonces,
  });
  if (!verified.ok) fail(400, verified.error);

  if (verified.payload.kind === "launch" && verified.payload.meta.platform === "minepad") {
    await minepadSend(input.signedTransaction);
    // The transaction's own first signature is its on-chain id, independent of Minepad's
    // response shape, since Solana signatures are deterministic over the signed message bytes.
    const transaction = Transaction.from(verified.raw);
    const signatureBytes = transaction.signature;
    if (!signatureBytes) fail(502, "The signed transaction is missing its signature.");
    return { signature: bs58.encode(signatureBytes), kind: verified.payload.kind, status: "sent" as const };
  }

  let signature: string;
  try {
    signature = await connection.sendRawTransaction(verified.raw, { preflightCommitment: "confirmed" });
  } catch (cause) {
    fail(502, `The network rejected the transaction: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  return { signature, kind: verified.payload.kind, status: "sent" as const };
}

export type TxState = "not-found" | "pending" | "confirmed" | "finalized" | "failed";

export async function signatureStatus(connection: Connection, signature: string): Promise<{ state: TxState; error: string | null }> {
  let status;
  try {
    status = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0];
  } catch {
    fail(400, "That is not a valid transaction signature.");
  }
  if (!status) return { state: "not-found", error: null };
  if (status.err) return { state: "failed", error: JSON.stringify(status.err) };
  if (status.confirmationStatus === "finalized") return { state: "finalized", error: null };
  if (status.confirmationStatus === "confirmed") return { state: "confirmed", error: null };
  return { state: "pending", error: null };
}

export interface Check {
  name: string;
  ok: boolean;
  expected: string;
  actual: string;
}

/**
 * Confirms a signed step of a Minepad launch against the chain. Minepad doesn't publish its
 * on-chain program id or token decimals, so this checks what every Solana transaction and SPL
 * mint can be checked for generically, not Minepad-specific account layouts.
 */
export async function verifyLaunch(input: { signature: string; intent: string }) {
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  const payload = openIntent(input.intent, requireIntentSecret(config));
  if (!payload || payload.kind !== "launch" || payload.cluster !== config.cluster || payload.meta.platform !== "minepad") {
    fail(400, "This Minepad launch was not prepared by this server on this network.");
  }
  const meta = payload.meta;
  const status = await signatureStatus(connection, input.signature);
  if (status.state === "failed") return { verified: false, state: status.state, error: status.error, checks: [] as Check[] };
  if (status.state !== "confirmed" && status.state !== "finalized") {
    return { verified: false, state: status.state, error: null, checks: [] as Check[] };
  }

  const checks: Check[] = [];
  const check = (name: string, expected: string, actual: string) => checks.push({ name, ok: expected === actual, expected, actual });
  const mintKey = new PublicKey(meta.mint);
  const transaction = await connection.getTransaction(input.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const keys = transaction?.transaction.message.staticAccountKeys.map((key) => key.toBase58()) ?? [];
  check(
    "exact reviewed transaction",
    payload.hash,
    transaction ? hashMessage(transaction.transaction.message.serialize()) : "(not available)",
  );
  check("transaction includes reviewed mint and payer", "yes", keys.includes(meta.mint) && keys.includes(meta.payer) ? "yes" : "no");

  try {
    const mintAccount = await connection.getAccountInfo(mintKey, "confirmed");
    check("mint account exists", "yes", mintAccount ? "yes" : "no");
  } catch (cause) {
    check("mint can be read from the chain", "yes", `no (${cause instanceof Error ? cause.name : "error"})`);
  }

  return {
    verified: checks.every((item) => item.ok),
    state: status.state,
    error: null,
    checks,
    mint: meta.mint,
    launchUrl: minepadTokenUrl(meta.mint),
  };
}

/**
 * Global cap so a burst of many client IPs cannot collectively exhaust the testnet faucet.
 * Separate from the per-IP limit in the route; it is a server-wide backstop.
 */
const MAX_AIRDROPS_PER_WINDOW = 20;
const AIRDROP_WINDOW_MS = 60_000;
const airdropWindow = { count: 0, resetAt: 0 };

function withinAirdropCap(now = Date.now()): void {
  if (now >= airdropWindow.resetAt) {
    airdropWindow.count = 0;
    airdropWindow.resetAt = now + AIRDROP_WINDOW_MS;
  }
  if (airdropWindow.count >= MAX_AIRDROPS_PER_WINDOW) {
    fail(429, "Too many airdrop requests right now. Please wait a minute and try again.");
  }
  airdropWindow.count += 1;
}

/**
 * Test SOL is offered on test networks only and refused on mainnet. An optional cluster lets a
 * UI pick devnet or testnet; the mainnet refusal is re-checked after resolution.
 */
export async function airdrop(address: unknown, cluster?: unknown) {
  const config = resolveCluster(cluster);
  if (config.cluster === "mainnet-beta") fail(400, "Airdrops are not available on mainnet.");
  withinAirdropCap();
  const connection = await getConnection(config);
  const to = publicKey(address, "address");
  try {
    return { signature: await connection.requestAirdrop(to, LAMPORTS_PER_SOL), sol: 1, network: config.cluster };
  } catch {
    fail(502, "The test network faucet refused the request. It is often rate limited; try again later.");
  }
}

export async function balance(address: unknown) {
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  return { network: config.cluster, sol: sol(await connection.getBalance(publicKey(address, "address"), "confirmed")) };
}
