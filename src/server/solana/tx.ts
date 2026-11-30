import { getMint, getTokenMetadata, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { bondingCurvePda, PUMP_PROGRAM_ID, PUMP_SDK } from "@pump-fun/pump-sdk";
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
import { getConnection, getSolanaConfig, requireIntentSecret, type SolanaConfig } from "./config";
import { hashMessage, INTENT_TTL_MS, openIntent, sealIntent, verifySigned, type IntentBody, type LaunchMeta, type NonceStore } from "./intent";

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

export async function prepareTransfer(input: { from: unknown; to: unknown; sol: unknown }): Promise<Prepared> {
  const config = getSolanaConfig();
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
  mint: unknown;
  name: unknown;
  symbol: unknown;
  uri: unknown;
}

/** Builds the official Pump.fun create_v2 transaction for the connected wallet to sign. */
export async function prepareLaunch(input: LaunchInput): Promise<Prepared> {
  const config = getSolanaConfig();
  if (config.cluster !== "mainnet-beta") {
    fail(503, "Pump.fun launches require SOLANA_CLUSTER=mainnet-beta. Unlock mainnet only after verifying your RPC and wallet.");
  }
  const connection = await getConnection(config);
  const payer = publicKey(input.payer, "payer");
  const mint = publicKey(input.mint, "mint");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const symbol = typeof input.symbol === "string" ? input.symbol.trim() : "";
  const uri = typeof input.uri === "string" ? input.uri.trim() : "";
  if (name.length < 1 || name.length > 32) fail(400, "The name must be 1 to 32 characters.");
  if (!/^[A-Za-z0-9]{1,13}$/.test(symbol)) fail(400, "The Pump.fun ticker must be 1 to 13 letters or numbers.");
  if (uri.length < 1 || uri.length > 200 || !/^(https:\/\/|ipfs:\/\/)\S+$/.test(uri)) {
    fail(400, "Upload your Pump.fun metadata first; the metadata URI must be HTTPS or IPFS and at most 200 characters.");
  }
  if (mint.equals(payer)) fail(400, "The token mint must be a new wallet-generated key.");
  const existingMint = await connection.getAccountInfo(mint, "confirmed");
  if (existingMint) fail(400, "This mint already exists. Prepare again to generate a fresh mint.");

  const createInstruction = await PUMP_SDK.createV2Instruction({
    mint,
    name,
    symbol,
    uri,
    creator: payer,
    user: payer,
    mayhemMode: false,
    cashback: false,
    holderReward: false,
  });
  const warnings = [
    "Pump.fun sets the token supply, decimals and bonding-curve terms. This flow does not include an initial buy.",
    "Your mint key signs locally in this browser; BrickFlow never receives its secret key.",
    "Creating a token may be regulated where you live. Check your local laws; this is not legal advice.",
  ];
  const meta: LaunchMeta = {
    platform: "pump.fun",
    payer: payer.toBase58(),
    mint: mint.toBase58(),
    name,
    symbol,
    uri,
  };
  return finish(
    connection,
    config,
    payer,
    [createInstruction],
    [],
    { kind: "launch", meta },
    {
      platform: "Pump.fun",
      name,
      symbol,
      metadataUri: uri,
      mintAddress: meta.mint,
      tokenStandard: "Pump.fun Token-2022",
      initialBuy: "None",
    },
    warnings,
    0,
  );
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

/** Confirms the Pump.fun mint metadata and bonding-curve account against the reviewed launch. */
export async function verifyLaunch(input: { signature: string; intent: string }) {
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  const payload = openIntent(input.intent, requireIntentSecret(config));
  if (!payload || payload.kind !== "launch" || payload.cluster !== config.cluster || payload.meta.platform !== "pump.fun") {
    fail(400, "This Pump.fun launch was not prepared by this server on this network.");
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
  check(
    "transaction calls Pump.fun",
    PUMP_PROGRAM_ID.toBase58(),
    keys.includes(PUMP_PROGRAM_ID.toBase58()) ? PUMP_PROGRAM_ID.toBase58() : "not found",
  );

  try {
    const mint = await getMint(connection, mintKey, "confirmed", TOKEN_2022_PROGRAM_ID);
    check("mint uses 6 decimals", "6", String(mint.decimals));
    check("mint has supply", "above zero", mint.supply > 0n ? "above zero" : "zero");
    const metadata = await getTokenMetadata(connection, mintKey, "confirmed", TOKEN_2022_PROGRAM_ID);
    check("name", meta.name, metadata?.name ?? "(missing)");
    check("symbol", meta.symbol, metadata?.symbol ?? "(missing)");
    check("metadata link", meta.uri, metadata?.uri ?? "(missing)");
    const curve = await connection.getAccountInfo(bondingCurvePda(mintKey), "confirmed");
    check("Pump.fun bonding curve exists", PUMP_PROGRAM_ID.toBase58(), curve?.owner.toBase58() ?? "(missing)");
  } catch (cause) {
    check("mint can be read from the chain", "yes", `no (${cause instanceof Error ? cause.name : "error"})`);
  }

  return {
    verified: checks.every((item) => item.ok),
    state: status.state,
    error: null,
    checks,
    mint: meta.mint,
    launchUrl: `https://pump.fun/coin/${meta.mint}`,
  };
}

/** Test SOL is offered on test networks only and refused on mainnet. */
export async function airdrop(address: unknown) {
  const config = getSolanaConfig();
  if (config.cluster === "mainnet-beta") fail(400, "Airdrops are not available on mainnet.");
  const connection = await getConnection(config);
  const to = publicKey(address, "address");
  try {
    return { signature: await connection.requestAirdrop(to, LAMPORTS_PER_SOL), sol: 1 };
  } catch {
    fail(502, "The test network faucet refused the request. It is often rate limited; try again later.");
  }
}

export async function balance(address: unknown) {
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  return { network: config.cluster, sol: sol(await connection.getBalance(publicKey(address, "address"), "confirmed")) };
}
