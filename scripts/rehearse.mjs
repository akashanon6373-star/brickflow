// Rehearses a launch and a transfer end to end against a running BrickFlow server on a TEST network.
// It stands in for the wallet with a throwaway keypair, so it must never be pointed at mainnet.
//
//   npm run dev            (with SOLANA_CLUSTER=devnet and TX_INTENT_SECRET set)
//   node scripts/rehearse.mjs http://localhost:3000
import { Keypair, Transaction } from "@solana/web3.js";

const base = process.argv[2] ?? "http://localhost:3000";

async function api(path, body) {
  const response = await fetch(base + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  return { status: response.status, data: await response.json() };
}

function step(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(signature) {
  for (let i = 0; i < 40; i++) {
    const { data } = await api(`/api/solana/status?signature=${signature}`);
    if (data.state === "confirmed" || data.state === "finalized" || data.state === "failed") return data;
    await sleep(1500);
  }
  return { state: "timeout" };
}

function sign(prepared, wallet) {
  const transaction = Transaction.from(Buffer.from(prepared.transaction, "base64"));
  transaction.partialSign(wallet);
  return transaction.serialize().toString("base64");
}

const health = await api("/api/solana/wallet");
if (health.status !== 200) {
  console.error("Server is not ready:", health.data.error);
  process.exit(1);
}
if (health.data.network === "mainnet-beta") {
  console.error("Refusing to run: this server is on mainnet.");
  process.exit(1);
}
console.log(`Network: ${health.data.network}, server limit ${health.data.maxTxSol} SOL\n`);

const wallet = Keypair.generate();
const address = wallet.publicKey.toBase58();

const drop = await api("/api/solana/wallet", { address });
step("test SOL airdrop requested", drop.status === 200, drop.data.error);
if (drop.status !== 200) process.exit(1);
step("airdrop confirmed", (await waitFor(drop.data.signature)).state !== "timeout");

const launchRequest = { kind: "launch", payer: address, name: "Rehearsal Coin", symbol: "RHRSL", supply: "1000000", decimals: 6, uri: "https://example.com/rehearsal.json" };
const launch = await api("/api/solana/prepare", launchRequest);
step("launch prepared and simulated", launch.status === 200 && launch.data.simulation?.ok === true, launch.data.error ?? launch.data.simulation?.error);
if (!launch.data.transaction) {
  console.log(launch.data.simulation?.logs?.join("\n"));
  process.exit(1);
}
console.log("      review:", JSON.stringify(launch.data.review));

const early = await api("/api/solana/verify-launch", { signature: drop.data.signature, intent: launch.data.intent });
step("an unrelated confirmed transaction does not verify the launch", early.data.verified === false);

const sent = await api("/api/solana/submit", { signedTransaction: sign(launch.data, wallet), intent: launch.data.intent });
step("signed launch accepted", sent.status === 200, sent.data.error);
if (sent.status !== 200) process.exit(1);
step("launch confirmed on-chain", (await waitFor(sent.data.signature)).state !== "timeout");

const verified = await api("/api/solana/verify-launch", { signature: sent.data.signature, intent: launch.data.intent });
step("launch verified on-chain", verified.data.verified === true);
for (const check of verified.data.checks ?? []) console.log(`      ${check.ok ? "ok " : "BAD"} ${check.name}: ${check.actual}`);

const replay = await api("/api/solana/submit", { signedTransaction: sign(launch.data, wallet), intent: launch.data.intent });
step("replaying the same launch is refused", replay.status === 400, replay.data.error);

const friend = Keypair.generate().publicKey.toBase58();
const transfer = await api("/api/solana/prepare", { kind: "transfer", from: address, to: friend, sol: 0.01 });
step("transfer prepared and simulated", transfer.status === 200 && transfer.data.simulation?.ok === true, transfer.data.error);

const other = await api("/api/solana/prepare", { kind: "transfer", from: address, to: friend, sol: 0.02 });
const swapped = await api("/api/solana/submit", { signedTransaction: sign(other.data, wallet), intent: transfer.data.intent });
step("a different transaction under a reviewed intent is refused", swapped.status === 400, swapped.data.error);

const paid = await api("/api/solana/submit", { signedTransaction: sign(transfer.data, wallet), intent: transfer.data.intent });
step("signed transfer accepted", paid.status === 200, paid.data.error);
if (paid.status === 200) step("transfer confirmed on-chain", (await waitFor(paid.data.signature)).state !== "timeout");
const received = await api(`/api/solana/wallet?address=${friend}`);
step("destination received 0.01 SOL", received.data.sol === 0.01, `balance ${received.data.sol}`);

const over = await api("/api/solana/prepare", { kind: "transfer", from: address, to: friend, sol: health.data.maxTxSol + 1 });
step("transfer above the server limit is refused", over.status === 400, over.data.error);

console.log(`\nMint: ${launch.data.review.mintAddress}`);
