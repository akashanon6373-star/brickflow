import { runProgram } from "@/engine/interpreter";
import { getBrick } from "@/engine/registry";
import type { Block, ProgramEvent, Receipt, Services } from "@/engine/types";
import { pollMontraTrades } from "./montra-trades";
import type { PollMontraTradesOptions } from "./montra-trades";
import { pollPumpTrades } from "./pump-trades";
import type { PumpTradePollRequest } from "./pump-trades";
import type { CloudStore, Deployment, TriggerState } from "./store";

/** AG-5: cloud timers run at most once a minute, whatever the brick says. */
export const MIN_TIMER_SECONDS = 60;
/** Lets a timer fire when the scheduler arrives slightly early. */
const TIMER_SLACK_MS = 5_000;
const CLOUD_TIMEOUT_MS = 20_000;

export type RunnerServices = Omit<Services, "memory"> & {
  pollMontraTrades?: (token: string, options?: PollMontraTradesOptions) => ReturnType<typeof pollMontraTrades>;
  pollPumpTrades?: (request: PumpTradePollRequest) => ReturnType<typeof pollPumpTrades>;
};

export interface RunnerOptions {
  services: RunnerServices;
  /** Server-wide cap; a deployment's own limit can only be lower. */
  maxTransferSol: number;
}

export interface TickSummary {
  deployments: number;
  runs: { deploymentId: string; runId: string; outcome: Receipt["outcome"] }[];
  skipped: { deploymentId: string; blockId: string; reason: string }[];
  errors: { deploymentId: string; message: string }[];
}

function eventBricks(deployment: Deployment): Block[] {
  return deployment.workspace.roots
    .map((root) => deployment.workspace.blocks[root.id])
    .filter((block) => block && !block.disabled && getBrick(block.type)?.shape === "event");
}

export async function runDeployment(
  store: CloudStore,
  deployment: Deployment,
  event: ProgramEvent,
  options: RunnerOptions,
): Promise<Receipt> {
  const receipt = await runProgram(deployment.workspace, event, {
    services: { ...options.services, memory: store.memory(deployment) },
    programVersion: deployment.version,
    limits: { timeoutMs: CLOUD_TIMEOUT_MS },
    settings: {
      enabled: deployment.status === "active",
      // The cloud never acts on demo data.
      liveDataOnly: true,
      previewLimitUsd: deployment.previewLimitUsd,
      transferLimitSol: Math.min(deployment.transferLimitSol, options.maxTransferSol),
    },
  });
  if (receipt.outcome === "no-match") return receipt;

  await store.saveRun(deployment, receipt);
  // Agents can only propose money movements; each proposal waits for a person to sign it.
  for (const effect of receipt.effects) {
    if (effect.kind === "transfer-proposal") await store.createApproval(deployment, receipt.runId, effect);
    if (effect.kind === "trade-proposal") await store.createTradeApproval(deployment, receipt.runId, effect);
  }
  return receipt;
}

/** Works out which triggers are due and records that they fired before anything runs. */
async function dueEvents(
  deployment: Deployment,
  services: RunnerServices,
  now: number,
  summary: TickSummary,
): Promise<{ events: ProgramEvent[]; state: Record<string, TriggerState> }> {
  const events: ProgramEvent[] = [];
  const state: Record<string, TriggerState> = {};
  const skip = (blockId: string, reason: string) => summary.skipped.push({ deploymentId: deployment.id, blockId, reason });

  for (const block of eventBricks(deployment)) {
    const previous = deployment.state[block.id] ?? {};
    state[block.id] = previous;

    if (block.type === "on_timer") {
      const interval = Math.max(MIN_TIMER_SECONDS, Number(block.fields.seconds)) * 1000;
      if (previous.lastFiredAt === undefined || now - previous.lastFiredAt >= interval - TIMER_SLACK_MS) {
        state[block.id] = { ...previous, lastFiredAt: now };
        events.push({ type: "timer", blockId: block.id });
      }
    } else if (block.type === "on_volume") {
      const token = String(block.fields.token).trim().replace(/^\$/, "").toUpperCase();
      if (token === "" || token === "ANY") {
        skip(block.id, "Cloud volume triggers need a specific token, not ANY.");
        continue;
      }
      let volume: number | null;
      try {
        const stats = await services.market.getToken(token);
        if (stats.demo) {
          skip(block.id, "Only demo market data is configured; the cloud never acts on demo data.");
          continue;
        }
        volume = stats.volume24h;
      } catch (cause) {
        skip(block.id, `Market data failed: ${cause instanceof Error ? cause.message : String(cause)}`);
        continue;
      }
      if (volume === null) {
        skip(block.id, "The market data provider did not report volume.");
        continue;
      }
      state[block.id] = { ...previous, lastVolume: volume };
      const threshold = Number(block.fields.threshold);
      // The first reading only sets a baseline, so a deploy never fires on volume that was already high.
      if (previous.lastVolume !== undefined && previous.lastVolume < threshold && volume >= threshold) {
        events.push({ type: "volume", token, volume, previousVolume: previous.lastVolume, blockId: block.id });
      }
    } else if (block.type === "on_buy" || block.type === "on_sell") {
      const token = String(block.fields.token ?? "").trim();
      const side = block.type === "on_buy" ? "buy" : "sell";
      const threshold = Math.max(0, Number(block.fields.minUsd));
      if (/^0x[a-f\d]{40}$/i.test(token)) {
        if (!services.pollMontraTrades) {
          skip(block.id, "Elysium trade polling is not configured.");
          continue;
        }
        try {
          const firstPage = await services.pollMontraTrades(token, { limit: 100 });
          const latestId = firstPage.cursor.latestId;
          if (previous.lastTradeId === undefined) {
            state[block.id] = { ...previous, ...(latestId ? { lastTradeId: latestId } : {}) };
            skip(block.id, "Trade history is baselined; only future trades can trigger this deployment.");
            continue;
          }

          const trades = [...firstPage.trades];
          let foundWatermark = trades.some((trade) => trade.id === previous.lastTradeId);
          let page = firstPage;
          let pages = 1;
          while (!foundWatermark && page.cursor.mayHaveMore && page.cursor.nextBefore && pages < 4) {
            page = await services.pollMontraTrades(token, { before: page.cursor.nextBefore, limit: 100 });
            trades.push(...page.trades);
            foundWatermark = page.trades.some((trade) => trade.id === previous.lastTradeId);
            pages++;
          }

          if (!foundWatermark) {
            if (page.cursor.mayHaveMore && pages >= 4) {
              skip(block.id, "Trade history is still catching up; the cursor was not advanced.");
              continue;
            }
            state[block.id] = { ...previous, ...(latestId ? { lastTradeId: latestId } : {}) };
            skip(block.id, "The previous trade cursor is outside provider history; history was rebaselined without replaying old trades.");
            continue;
          }

          state[block.id] = { ...previous, ...(latestId ? { lastTradeId: latestId } : {}) };
          const watermarkIndex = trades.findIndex((trade) => trade.id === previous.lastTradeId);
          for (const trade of trades.slice(0, watermarkIndex).reverse()) {
            if (trade.isBuy !== (side === "buy") || trade.volumeUsd < threshold) continue;
            events.push({
              type: side,
              token: firstPage.token,
              amountUsd: trade.volumeUsd,
              wallet: trade.sender,
              blockId: block.id,
              sourceId: trade.id,
            });
          }
        } catch (cause) {
          skip(block.id, `Elysium trade polling failed: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
      } else if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(token)) {
        if (!services.pollPumpTrades) {
          skip(block.id, "Solana trade polling is not configured.");
          continue;
        }
        try {
          const result = await services.pollPumpTrades({ mint: token, cursor: previous.pumpCursor ?? null });
          const wsolMint = "So11111111111111111111111111111111111111112";
          const eligibleTrades = result.trades.filter((trade) => trade.quoteMint === wsolMint && trade.side === side);
          if (eligibleTrades.length > 0) {
            const sol = await services.market.getToken("SOL");
            if (sol.demo || sol.price === null || !Number.isFinite(sol.price) || sol.price <= 0) {
              skip(block.id, "A live SOL/USD price is required to evaluate Solana trade thresholds; the cursor was not advanced.");
              continue;
            }
            const ordered = [...eligibleTrades].reverse();
            for (const trade of ordered) {
              const rawQuote = BigInt(trade.quoteAmount);
              const solWhole = rawQuote / 1_000_000_000n;
              const solFraction = (rawQuote % 1_000_000_000n).toString().padStart(9, "0");
              const volumeUsd = Number(`${solWhole}.${solFraction}`) * sol.price;
              if (!Number.isFinite(volumeUsd) || volumeUsd < threshold) continue;
              events.push({
                type: side,
                token: trade.mint,
                amountUsd: volumeUsd,
                wallet: trade.trader,
                blockId: block.id,
                sourceId: `${trade.signature}:${trade.eventIndex}`,
              });
            }
          }
          state[block.id] = { ...previous, pumpCursor: result.cursor };
          if (!result.complete) skip(block.id, "Solana trade history is catching up; remaining pages will be checked on the next scheduler pass.");
        } catch (cause) {
          skip(block.id, `Solana trade polling failed: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
      } else {
        skip(block.id, "Cloud buy/sell triggers need a Solana mint or Elysium token contract address.");
      }
    }
    // Holder triggers need a chain data provider and do not run in the cloud yet.
    // Webhook triggers arrive through /api/hooks, and manual triggers need a person.
  }
  return { events, state };
}

/** One scheduler pass over every active deployment. Safe to call again: state is saved before runs start. */
export async function tick(store: CloudStore, options: RunnerOptions, now = options.services.now()): Promise<TickSummary> {
  const summary: TickSummary = { deployments: 0, runs: [], skipped: [], errors: [] };
  for (const deployment of await store.listActiveDeployments()) {
    summary.deployments++;
    try {
      const { events, state } = await dueEvents(deployment, options.services, now, summary);
      await store.saveState(deployment.id, state);
      for (const event of events) {
        const receipt = await runDeployment(store, deployment, event, options);
        summary.runs.push({ deploymentId: deployment.id, runId: receipt.runId, outcome: receipt.outcome });
      }
    } catch (cause) {
      // One broken deployment must not stop the others.
      summary.errors.push({ deploymentId: deployment.id, message: cause instanceof Error ? cause.message : String(cause) });
    }
  }
  return summary;
}
