import { Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { abortableSleep, demoAi, demoMarket, simulatedWebhooks } from "@/engine/demo";
import { specToWorkspace, type BlockSpec } from "@/engine/spec";
import { TEMPLATES } from "@/engine/templates";
import type { TokenStats, Workspace } from "@/engine/types";
import { buildProgram, demoPlan } from "@/server/ai";
import { signHook, verifyHookSignature } from "@/server/cloud/hooks";
import { runDeployment, tick, type RunnerOptions } from "@/server/cloud/runner";
import { memoryCloudStore, type Deployment } from "@/server/cloud/store";
import { getSolanaConfig } from "@/server/solana/config";
import { prepareLaunch } from "@/server/solana/tx";
import { getElysiumConfig } from "@/server/elysium/config";
import { INTENT_TTL_MS, memoryNonceStore, openIntent, sealIntent, verifySigned } from "@/server/solana/intent";
import { integrationStatus } from "@/server/status";
import { outboundWebhooks } from "@/server/webhooks";

const SECRET = "0123456789abcdef0123456789abcdef-test";
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";

afterEach(() => vi.unstubAllEnvs());

function build(stacks: BlockSpec[][]): Workspace {
  const result = specToWorkspace({ stacks });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.workspace;
}

function transfer(from: Keypair, to: Keypair, lamports: number) {
  return new Transaction({ feePayer: from.publicKey, recentBlockhash: BLOCKHASH }).add(
    SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to.publicKey, lamports }),
  );
}

describe("transaction intents", () => {
  const from = Keypair.generate();
  const to = Keypair.generate();
  const body = { kind: "transfer" as const, meta: { from: from.publicKey.toBase58(), to: to.publicKey.toBase58(), lamports: 1000 } };
  const options = () => ({ secret: SECRET, cluster: "devnet", nonces: memoryNonceStore() });
  const signed = (tx: Transaction, signer = from) => {
    tx.sign(signer);
    return tx.serialize().toString("base64");
  };

  it("accepts the reviewed transaction once, then refuses a replay", async () => {
    const tx = transfer(from, to, 1000);
    const intent = sealIntent(tx.serializeMessage(), "devnet", body, SECRET);
    const wire = signed(tx);
    const opts = options();
    const first = await verifySigned(wire, intent, opts);
    expect(first.ok).toBe(true);
    const replay = await verifySigned(wire, intent, opts);
    expect(replay).toEqual({ ok: false, error: "This transaction was already submitted." });
  });

  it("refuses a transaction that differs from the one reviewed", async () => {
    const intent = sealIntent(transfer(from, to, 1000).serializeMessage(), "devnet", body, SECRET);
    const bigger = await verifySigned(signed(transfer(from, to, 5 * LAMPORTS_PER_SOL)), intent, options());
    expect(bigger).toEqual({ ok: false, error: "The signed transaction is not the one that was reviewed." });
    const redirected = await verifySigned(signed(transfer(from, Keypair.generate(), 1000)), intent, options());
    expect(redirected.ok).toBe(false);
  });

  it("refuses unsigned, expired, forged and wrong-network submissions", async () => {
    const tx = transfer(from, to, 1000);
    const message = tx.serializeMessage();
    const intent = sealIntent(message, "devnet", body, SECRET);

    const unsigned = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    expect(await verifySigned(unsigned, intent, options())).toMatchObject({ ok: false, error: expect.stringMatching(/signature/) });

    const wire = signed(tx);
    const late = await verifySigned(wire, intent, { ...options(), now: Date.now() + INTENT_TTL_MS + 1 });
    expect(late).toMatchObject({ ok: false, error: expect.stringMatching(/expired/) });

    const forged = sealIntent(message, "devnet", body, "another-secret-another-secret-another");
    expect(await verifySigned(wire, forged, options())).toMatchObject({ ok: false, error: expect.stringMatching(/not prepared/) });

    const [payload, mac] = intent.split(".");
    const edited = Buffer.from(JSON.stringify({ ...openIntent(intent, SECRET), exp: Date.now() + 1e9 })).toString("base64url");
    expect(payload).not.toBe(edited);
    expect(await verifySigned(wire, `${edited}.${mac}`, options())).toMatchObject({ ok: false });

    expect(await verifySigned(wire, intent, { ...options(), cluster: "mainnet-beta" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/different network/),
    });
    expect(await verifySigned("not a transaction", intent, options())).toMatchObject({ ok: false });
  });
});

describe("solana configuration", () => {
  it("defaults to devnet and keeps mainnet locked until both settings are present", () => {
    expect(getSolanaConfig()).toMatchObject({ cluster: "devnet", locked: undefined, maxTxSol: 0.5 });
    vi.stubEnv("SOLANA_CLUSTER", "mainnet-beta");
    expect(getSolanaConfig().locked).toMatch(/Mainnet is locked/);
    vi.stubEnv("SOLANA_ALLOW_MAINNET", "true");
    expect(getSolanaConfig().locked).toBeUndefined();
  });

  describe("elysium configuration", () => {
    it("defaults to Montra and keeps mainnet launches locked until explicitly enabled", () => {
      vi.stubEnv("ELYSIUM_RPC_URL", "");
      vi.stubEnv("ELYSIUM_CHAIN_ID", "");
      vi.stubEnv("ELYSIUM_ALLOW_MAINNET", "");
      vi.stubEnv("TX_INTENT_SECRET", "");
      expect(getElysiumConfig()).toMatchObject({
        rpcUrl: "https://rpc.montramarkets.xyz",
        chainId: 99901,
      });
      expect(getElysiumConfig().locked).toMatch(/ELYSIUM_ALLOW_MAINNET/);

      vi.stubEnv("ELYSIUM_RPC_URL", "https://rpc.example");
      vi.stubEnv("ELYSIUM_CHAIN_ID", "12345");
      vi.stubEnv("ELYSIUM_ALLOW_MAINNET", "true");
      expect(getElysiumConfig().locked).toMatch(/chain ID 99901/);

      vi.stubEnv("ELYSIUM_CHAIN_ID", "99901");
      expect(getElysiumConfig().locked).toMatch(/TX_INTENT_SECRET/);

      vi.stubEnv("TX_INTENT_SECRET", SECRET);
      expect(getElysiumConfig()).toMatchObject({
        chainId: 99901,
        locked: undefined,
        maxDeployNative: 1,
      });

      vi.stubEnv("ELYSIUM_RPC_URL", "not a url");
      expect(() => getElysiumConfig()).not.toThrow();
      expect(getElysiumConfig().locked).toMatch(/HTTPS Montra RPC/);
    });
  });

  it("rejects unknown clusters, bad limits and short secrets", () => {
    vi.stubEnv("SOLANA_CLUSTER", "mainnet");
    expect(getSolanaConfig().locked).toMatch(/not one of/);
    vi.stubEnv("SOLANA_CLUSTER", "devnet");
    vi.stubEnv("SOLANA_MAX_TX_SOL", "-1");
    expect(getSolanaConfig().locked).toMatch(/above zero/);
    vi.stubEnv("TX_INTENT_SECRET", "short");
    expect(getSolanaConfig().intentSecret).toBeUndefined();
    vi.stubEnv("TX_INTENT_SECRET", SECRET);
    expect(getSolanaConfig().intentSecret).toBe(SECRET);
  });

  it("only enables Pump.fun token creation on explicitly configured mainnet", async () => {
    vi.stubEnv("SOLANA_CLUSTER", "devnet");
    // The launch resolves mainnet directly; when that network is not unlocked the request
    // is refused with the standard mainnet-lock message.
    await expect(prepareLaunch({ payer: "", mint: "", name: "", symbol: "", uri: "" }))
      .rejects.toMatchObject({ status: 503, message: expect.stringMatching(/Mainnet is locked.*SOLANA_ALLOW_MAINNET/) });
  });
});

describe("cloud runner", () => {
  const live: TokenStats = { symbol: "BRIK", price: 1, volume24h: 8000, holders: null, liquidity: 1, marketCap: 1, demo: false };
  const options = (now: () => number, market = demoMarket): RunnerOptions => ({
    services: { market, ai: demoAi, webhooks: simulatedWebhooks, now, sleep: abortableSleep },
    maxTransferSol: 0.5,
  });
  const deployment = (workspace: Workspace, extra: Partial<Deployment> = {}): Deployment => ({
    id: "d1",
    userId: "u1",
    name: "Agent",
    workspace,
    version: 3,
    status: "active",
    webhookSecret: "s",
    transferLimitSol: 0.05,
    previewLimitUsd: 100,
    state: {},
    ...extra,
  });
  const log: BlockSpec = { type: "log", inputs: { message: { type: "text", fields: { value: "tick" } } } };

  it("fires timers when due, at most once a minute, and skips paused agents", async () => {
    let now = 1_000_000;
    const cloud = memoryCloudStore([
      deployment(build([[{ type: "on_timer", fields: { seconds: 5 } }, log]])),
      deployment(build([[{ type: "on_timer", fields: { seconds: 5 } }, log]]), { id: "d2", status: "paused" }),
    ]);
    const opts = options(() => now);

    expect((await tick(cloud.store, opts)).runs).toHaveLength(1);
    now += 30_000;
    expect((await tick(cloud.store, opts)).runs).toHaveLength(0);
    now += 30_000;
    expect((await tick(cloud.store, opts)).runs).toHaveLength(1);
    expect(cloud.runs.map((r) => r.deploymentId)).toEqual(["d1", "d1"]);
    expect(cloud.runs[0].receipt.programVersion).toBe(3);
  });

  it("fires a volume trigger only on a live crossing, never on demo data or the first reading", async () => {
    const ws = build([[{ type: "on_volume", fields: { token: "BRIK", threshold: 10_000 } }, log]]);
    const demo = memoryCloudStore([deployment(ws)]);
    const skipped = await tick(demo.store, options(() => 1));
    expect(skipped.runs).toHaveLength(0);
    expect(skipped.skipped[0].reason).toMatch(/never acts on demo data/);

    let volume = 12_000;
    const market = { getToken: async () => ({ ...live, volume24h: volume }) };
    const cloud = memoryCloudStore([deployment(ws)]);
    expect((await tick(cloud.store, options(() => 1, market))).runs).toHaveLength(0);
    volume = 9_000;
    expect((await tick(cloud.store, options(() => 2, market))).runs).toHaveLength(0);
    volume = 11_000;
    expect((await tick(cloud.store, options(() => 3, market))).runs).toHaveLength(1);
    expect((await tick(cloud.store, options(() => 4, market))).runs).toHaveLength(0);
    expect(cloud.runs[0].receipt.trigger).toMatchObject({ type: "volume", previousVolume: 9000, volume: 11000 });
  });

  it("baselines Elysium trade history, then emits only matching newer trades above the threshold", async () => {
    const prepareBuy: BlockSpec = {
      type: "prepare_buy",
      fields: { token: "ANY" },
      inputs: { usd: { type: "number", fields: { value: 25 } } },
    };
    const workspace = build([[{ type: "on_buy", fields: { token: "0x0000000000000000000000000000000000000001", minUsd: 50 } }, prepareBuy]]);
    const cloud = memoryCloudStore([deployment(workspace)]);
    let rows = [
      { id: "2", isBuy: true, volumeUsd: 100, sender: "0x0000000000000000000000000000000000000002" },
      { id: "1", isBuy: true, volumeUsd: 100, sender: "0x0000000000000000000000000000000000000003" },
    ];
    const opts = options(() => 1);
    opts.services.pollMontraTrades = async (token) => ({
      token: token.toLowerCase() as `0x${string}`,
      poolId: `0x${"0".repeat(64)}` as `0x${string}`,
      quote: {
        address: "0x0000000000000000000000000000000000000000",
        symbol: "HYPE",
        decimals: 18,
        usd: 1,
      },
      quoteUsd: 1,
      trades: rows.map((trade) => ({
        ...trade,
        quoteAmount: String(BigInt(trade.volumeUsd) * 10n ** 18n),
        quoteAmountNormalized: trade.volumeUsd,
        tokenAmount: "1",
        quoteUsd: 1,
        txHash: "0x" + "0".repeat(64),
        block: 1,
        logIndex: 0,
      })),
      cursor: { requestedBefore: null, nextBefore: rows.at(-1)?.id ?? null, latestId: rows[0]?.id ?? null, mayHaveMore: false },
    });

    expect((await tick(cloud.store, opts)).runs).toHaveLength(0);
    rows = [
      { id: "3", isBuy: true, volumeUsd: 100, sender: "0x0000000000000000000000000000000000000004" },
      { id: "2", isBuy: true, volumeUsd: 100, sender: "0x0000000000000000000000000000000000000002" },
      { id: "1", isBuy: true, volumeUsd: 100, sender: "0x0000000000000000000000000000000000000003" },
    ];
    expect((await tick(cloud.store, opts)).runs).toHaveLength(1);
    expect(cloud.runs[0].receipt.trigger).toMatchObject({ type: "buy", sourceId: "3" });
    expect(cloud.tradeApprovals).toMatchObject([
      { chain: "elysium", side: "buy", token: "0x0000000000000000000000000000000000000001", amountUsd: 25, sourceId: "3" },
    ]);
  });

  it("baselines Solana trade history and evaluates only supported SOL-quoted trades", async () => {
    const mint = "11111111111111111111111111111111";
    const prepareBuy: BlockSpec = {
      type: "prepare_buy",
      fields: { token: "ANY" },
      inputs: { usd: { type: "number", fields: { value: 25 } } },
    };
    const workspace = build([[{ type: "on_buy", fields: { token: mint, minUsd: 50 } }, prepareBuy]]);
    const cloud = memoryCloudStore([deployment(workspace)]);
    const opts = options(() => 1, { getToken: async () => ({ ...live, price: 100 }) });
    const wsol = "So11111111111111111111111111111111111111112";
    opts.services.pollPumpTrades = async ({ cursor }) => ({
      mint,
      network: "mainnet-beta",
      trades: cursor
        ? [{
            signature: "signature",
            eventIndex: 0,
            mint,
            venue: "pump",
            side: "buy",
            trader: "11111111111111111111111111111111",
            quoteMint: wsol,
            tokenAmount: "1000",
            quoteAmount: "1000000000",
            timestamp: "1",
          }]
        : [],
      cursor: { initialized: true, lastSeenSignature: "signature", throughSignature: null, beforeSignature: null },
      complete: true,
      rpcReads: 1,
    });

    expect((await tick(cloud.store, opts)).runs).toHaveLength(0);
    expect((await tick(cloud.store, opts)).runs).toHaveLength(1);
    expect(cloud.runs[0].receipt.trigger).toMatchObject({ type: "buy", amountUsd: 100, sourceId: "signature:0" });
    expect(cloud.tradeApprovals).toMatchObject([
      { chain: "solana", side: "buy", token: mint, amountUsd: 25, sourceId: "signature:0" },
    ]);
  });

  it("turns transfer proposals into pending approvals and applies the lower of the two limits", async () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    const spec = TEMPLATES.find((t) => t.id === "buyer-reward-proposal")!.spec;
    const result = specToWorkspace(spec);
    if (!result.ok) throw new Error("template");
    const cloud = memoryCloudStore();
    const event = { type: "buy" as const, token: "BRIK", amountUsd: 20_000, wallet };

    const ok = await runDeployment(cloud.store, deployment(result.workspace), event, options(() => 1));
    expect(ok.outcome).toBe("success");
    expect(cloud.approvals).toEqual([expect.objectContaining({ status: "pending", proposal: expect.objectContaining({ to: wallet, sol: 0.01 }) })]);

    const capped = await runDeployment(cloud.store, deployment(result.workspace, { transferLimitSol: 5 }), event, {
      ...options(() => 1),
      maxTransferSol: 0.001,
    });
    expect(capped.outcome).toBe("failure");
    expect(cloud.approvals).toHaveLength(1);
  });

  it("keeps going when one deployment is broken", async () => {
    const broken = deployment({ blocks: {}, roots: [{ id: "ghost", x: 0, y: 0 }] }, { id: "bad" });
    const cloud = memoryCloudStore([broken, deployment(build([[{ type: "on_timer" }, log]]))]);
    const summary = await tick(cloud.store, options(() => 1));
    expect(summary.deployments).toBe(2);
    expect(summary.runs).toHaveLength(1);
  });
});

describe("inbound webhooks", () => {
  it("accepts only a correctly signed, recent request", () => {
    const now = 1_700_000_000_000;
    const timestamp = String(now);
    const body = '{"name":"announce"}';
    const signature = signHook("secret", timestamp, body);
    const check = (extra: object) => verifyHookSignature({ secret: "secret", signature, timestamp, body, now, ...extra });
    expect(check({})).toBeNull();
    expect(check({ body: '{"name":"other"}' })).toBe("bad signature");
    expect(check({ secret: "wrong" })).toBe("bad signature");
    expect(check({ now: now + 6 * 60_000 })).toBe("stale timestamp");
    expect(check({ signature: null })).toBe("missing signature");
    expect(check({ secret: undefined })).toBe("missing signature");
  });
});

describe("AI builder without a key", () => {
  it("uses the labelled demo planner and only produces valid programs", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    for (const prompt of [
      "When a coin reaches 250 holders, create an agent that posts an update",
      "When $BRIK volume crosses $25k, post to the feed",
      "When someone buys more than $5k, alert me",
      "Every hour post a digest",
      "Relay my webhook to Discord",
      "Say hello",
    ]) {
      const result = await buildProgram(prompt);
      expect(result, prompt).toMatchObject({ ok: true, mode: "demo" });
    }
    expect(demoPlan("volume crosses $25k").stacks[0][0].fields).toMatchObject({ threshold: 25_000 });
    expect(demoPlan("reaches 250 holders").stacks[0][0].fields).toMatchObject({ count: 250 });
  });
});

describe("integration status and webhooks", () => {
  it("reports demo and not-configured states honestly with no configuration", () => {
    for (const name of ["GROQ_API_KEY", "GROQ_MODEL", "ANTHROPIC_API_KEY", "MARKET_DATA_PROVIDER", "WEBHOOK_LIVE", "NEXT_PUBLIC_SUPABASE_URL", "TX_INTENT_SECRET", "ELYSIUM_RPC_URL", "ELYSIUM_CHAIN_ID", "ELYSIUM_ALLOW_MAINNET"]) {
      vi.stubEnv(name, "");
    }
    const integrations = integrationStatus();
    const states = Object.fromEntries(integrations.map((i) => [i.id, i.state]));
    expect(states).toMatchObject({
      engine: "working",
      ai: "demo",
      market: "demo",
      webhooks: "demo",
      "cloud-auth": "not-configured",
      "cloud-runner": "not-configured",
      solana: "not-configured",
      elysium: "not-configured",
      swaps: "not-configured",
    });
    expect(JSON.stringify(integrations)).not.toMatch(/(?:GROQ_API_KEY|ANTHROPIC_API_KEY|TX_INTENT_SECRET)/);
    expect(integrations.find((integration) => integration.id === "swaps")?.detail).toMatch(/wallet signing.+not available/i);
  });

  it("reports Groq as the active AI provider without exposing configuration keys", () => {
    vi.stubEnv("GROQ_API_KEY", "gsk-test-secret");
    vi.stubEnv("ANTHROPIC_API_KEY", "anthropic-test-secret");
    const integrations = integrationStatus();
    const ai = integrations.find((integration) => integration.id === "ai");

    expect(ai).toMatchObject({ state: "working", detail: expect.stringContaining("Groq") });
    expect(JSON.stringify(integrations)).not.toContain("gsk-test-secret");
    expect(JSON.stringify(integrations)).not.toContain("anthropic-test-secret");
    expect(JSON.stringify(integrations)).not.toMatch(/(?:GROQ_API_KEY|ANTHROPIC_API_KEY|TX_INTENT_SECRET)/);
  });

  it("simulates webhooks by default and refuses hosts that are not allowlisted", async () => {
    vi.stubEnv("WEBHOOK_LIVE", "");
    expect(await outboundWebhooks.send("https://example.com/x", "hi")).toEqual({ delivered: false, simulated: true });
    vi.stubEnv("WEBHOOK_LIVE", "true");
    vi.stubEnv("WEBHOOK_ALLOWLIST", "discord.com");
    await expect(outboundWebhooks.send("https://evil.example/x", "hi")).rejects.toThrow(/allowlist/);
    await expect(outboundWebhooks.send("http://discord.com/x", "hi")).rejects.toThrow(/https/);
  });
});
