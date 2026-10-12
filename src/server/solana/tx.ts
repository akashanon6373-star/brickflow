import {
  AuthorityType,
  ExtensionType,
  LENGTH_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TYPE_SIZE,
  createAssociatedTokenAccountInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  createMintToInstruction,
  createSetAuthorityInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
  getMintLen,
  getTokenMetadata,
} from "@solana/spl-token";
import { createInitializeInstruction, pack, type TokenMetadata } from "@solana/spl-token-metadata";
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
import { INTENT_TTL_MS, openIntent, sealIntent, verifySigned, type IntentBody, type LaunchMeta, type NonceStore } from "./intent";

const U64_MAX = (1n << 64n) - 1n;

export interface Simulation {
  ok: boolean;
  error: string | null;
  logs: string[];
  unitsConsumed: number | null;
}

export interface Prepared {
  /** Base64 transaction for the wallet to sign. Null when the simulation failed. */
  transaction: string | null;
  /** Sealed record of exactly what was reviewed. Null when the simulation failed. */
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
    // The wallet has not signed yet, so signatures are not checked during simulation.
    connection.simulateTransaction(new VersionedTransaction(message), { sigVerify: false, commitment: "confirmed" }),
  ]);

  const feeLamports = fee.value ?? 5000 * (signers.length + 1);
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
    // A transaction that fails simulation is never offered for signing.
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
  // SEC-4: the server cap applies no matter what limit the user chose.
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
  uri?: unknown;
  decimals?: unknown;
  supply: unknown;
  fixedSupply?: unknown;
  noFreeze?: unknown;
}

/** SOL-2: a Token-2022 mint with on-chain name, symbol and optional metadata URI, owned by the connected wallet. */
export async function prepareLaunch(input: LaunchInput): Promise<Prepared> {
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  const payer = publicKey(input.payer, "payer");

  const name = typeof input.name === "string" ? input.name.trim() : "";
  const symbol = typeof input.symbol === "string" ? input.symbol.trim() : "";
  const uri = typeof input.uri === "string" ? input.uri.trim() : "";
  if (name.length < 1 || name.length > 32) fail(400, "The name must be 1 to 32 characters.");
  if (!/^[A-Za-z0-9]{1,10}$/.test(symbol)) fail(400, "The symbol must be 1 to 10 letters or numbers.");
  if (uri && (!/^https:\/\/\S+$/.test(uri) || uri.length > 200)) fail(400, "The metadata link must be an https:// URL of at most 200 characters.");

  const decimals = input.decimals === undefined ? 6 : input.decimals;
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 9) {
    fail(400, "Decimals must be a whole number from 0 to 9.");
  }
  if (typeof input.supply !== "string" || !/^[1-9]\d{0,18}$/.test(input.supply)) {
    fail(400, "Supply must be a whole number of tokens above zero, sent as text.");
  }
  const supply = BigInt(input.supply) * 10n ** BigInt(decimals);
  if (supply > U64_MAX) fail(400, "That supply with those decimals is larger than Solana allows.");
  const fixedSupply = input.fixedSupply !== false;
  const noFreeze = input.noFreeze !== false;

  // The mint address is a fresh keypair that signs once to create the account and is then discarded.
  // It never controls the token: every authority is the connected wallet (or nobody).
  const mint = Keypair.generate();
  const metadata: TokenMetadata = { mint: mint.publicKey, updateAuthority: payer, name, symbol, uri, additionalMetadata: [] };
  const mintSpace = getMintLen([ExtensionType.MetadataPointer]);
  const metadataSpace = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
  const rent = await connection.getMinimumBalanceForRentExemption(mintSpace + metadataSpace);
  const account = getAssociatedTokenAddressSync(mint.publicKey, payer, false, TOKEN_2022_PROGRAM_ID);
  const accountRent = await connection.getMinimumBalanceForRentExemption(165);

  const instructions: TransactionInstruction[] = [
    SystemProgram.createAccount({
      fromPubkey: payer,
      newAccountPubkey: mint.publicKey,
      space: mintSpace,
      lamports: rent,
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    createInitializeMetadataPointerInstruction(mint.publicKey, payer, mint.publicKey, TOKEN_2022_PROGRAM_ID),
    createInitializeMintInstruction(mint.publicKey, decimals, payer, noFreeze ? null : payer, TOKEN_2022_PROGRAM_ID),
    createInitializeInstruction({
      programId: TOKEN_2022_PROGRAM_ID,
      metadata: mint.publicKey,
      updateAuthority: payer,
      mint: mint.publicKey,
      mintAuthority: payer,
      name,
      symbol,
      uri,
    }),
    createAssociatedTokenAccountInstruction(payer, account, payer, mint.publicKey, TOKEN_2022_PROGRAM_ID),
    createMintToInstruction(mint.publicKey, account, payer, supply, [], TOKEN_2022_PROGRAM_ID),
  ];
  if (fixedSupply) {
    instructions.push(
      createSetAuthorityInstruction(mint.publicKey, payer, AuthorityType.MintTokens, null, [], TOKEN_2022_PROGRAM_ID),
    );
  }

  const warnings: string[] = [];
  if (!fixedSupply) warnings.push("Supply is not fixed: this wallet can mint more tokens later.");
  if (!noFreeze) warnings.push("This wallet will be able to freeze holders' token accounts.");
  if (!uri) warnings.push("No metadata link: wallets and explorers will show the token without an image.");
  warnings.push("Creating a token may be regulated where you live. Check your local laws; this is not legal advice.");

  const meta: LaunchMeta = {
    payer: payer.toBase58(),
    mint: mint.publicKey.toBase58(),
    name,
    symbol,
    uri,
    decimals,
    supply: supply.toString(),
    fixedSupply,
    noFreeze,
  };
  return finish(
    connection,
    config,
    payer,
    instructions,
    [mint],
    { kind: "launch", meta },
    {
      name,
      symbol,
      metadataUri: uri || null,
      supply: input.supply,
      decimals,
      mintAddress: meta.mint,
      mintAuthority: fixedSupply ? "none (supply is fixed)" : meta.payer,
      freezeAuthority: noFreeze ? "none" : meta.payer,
      updateAuthority: meta.payer,
      rentSol: sol(rent + accountRent),
    },
    warnings,
    rent + accountRent,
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
  // Sent is not done: the caller must poll the status until the chain confirms it.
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
 * SOL-4: after confirmation the launch is read back from the chain and compared with what was reviewed.
 * A launch is only "verified" when every check passes.
 */
export async function verifyLaunch(input: { signature: string; intent: string }) {
  const config = getSolanaConfig();
  const connection = await getConnection(config);
  const payload = openIntent(input.intent, requireIntentSecret(config));
  if (!payload || payload.kind !== "launch" || payload.cluster !== config.cluster) {
    fail(400, "This launch was not prepared by this server on this network.");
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
  const payer = new PublicKey(meta.payer);

  const transaction = await connection.getTransaction(input.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const keys = transaction?.transaction.message.staticAccountKeys.map((key) => key.toBase58()) ?? [];
  check("transaction creates this mint", "yes", keys.includes(meta.mint) && keys[0] === meta.payer ? "yes" : "no");

  try {
    const mint = await getMint(connection, mintKey, "confirmed", TOKEN_2022_PROGRAM_ID);
    check("supply", meta.supply, mint.supply.toString());
    check("decimals", String(meta.decimals), String(mint.decimals));
    check("mint authority", meta.fixedSupply ? "none" : meta.payer, mint.mintAuthority?.toBase58() ?? "none");
    check("freeze authority", meta.noFreeze ? "none" : meta.payer, mint.freezeAuthority?.toBase58() ?? "none");

    const metadata = await getTokenMetadata(connection, mintKey, "confirmed", TOKEN_2022_PROGRAM_ID);
    check("name", meta.name, metadata?.name ?? "(missing)");
    check("symbol", meta.symbol, metadata?.symbol ?? "(missing)");
    check("metadata link", meta.uri, metadata?.uri ?? "(missing)");

    const holder = getAssociatedTokenAddressSync(mintKey, payer, false, TOKEN_2022_PROGRAM_ID);
    const account = await getAccount(connection, holder, "confirmed", TOKEN_2022_PROGRAM_ID);
    check("creator balance", meta.supply, account.amount.toString());
  } catch (cause) {
    check("mint can be read from the chain", "yes", `no (${cause instanceof Error ? cause.name : "error"})`);
  }

  return { verified: checks.every((c) => c.ok), state: status.state, error: null, checks, mint: meta.mint };
}

/** SOL-7: test SOL is offered on test networks only and refused on mainnet. */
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
