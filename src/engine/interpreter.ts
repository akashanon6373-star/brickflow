import { getBrick } from "./registry";
import {
  DEFAULT_LIMITS,
  DEFAULT_SETTINGS,
  type Block,
  type Effect,
  type Limits,
  type Outcome,
  type ProgramEvent,
  type Receipt,
  type RunSettings,
  type Services,
  type Step,
  type TokenStats,
  type Value,
  type Workspace,
} from "./types";
import { isSolanaAddress, validate } from "./validate";
import { newId } from "./workspace";

export interface RunOptions {
  services: Services;
  limits?: Partial<Limits>;
  settings?: Partial<RunSettings>;
  signal?: AbortSignal;
  programVersion?: number;
  /** Called as each brick finishes, so a UI can light it up. */
  onStep?: (step: Step) => void;
}

class BrickError extends Error {
  constructor(
    readonly blockId: string,
    message: string,
  ) {
    super(message);
  }
}

/** Ends the whole run early: timeout, cancellation or an exhausted step budget. */
class RunHalt extends Error {
  constructor(
    readonly outcome: Outcome,
    message: string,
  ) {
    super(message);
  }
}

/** Raised by the "stop" brick to end the current stack normally. */
class StopStack extends Error {}

interface AgentState {
  name: string;
  role: string;
  mood: string;
  instructions: string;
}

export async function hashProgram(ws: Workspace): Promise<string> {
  const canonical = JSON.stringify(
    Object.keys(ws.blocks)
      .sort()
      .map((id) => {
        const b = ws.blocks[id];
        return [id, b.type, sortEntries(b.fields), sortEntries(b.inputs), sortEntries(b.slots), b.next, !!b.disabled];
      }),
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sortEntries<T>(record: Record<string, T>): [string, T][] {
  return Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function sameToken(field: unknown, token: string | undefined): boolean {
  const wanted = String(field ?? "ANY").trim().replace(/^\$/, "").toUpperCase();
  if (wanted === "" || wanted === "ANY") return true;
  return wanted === (token ?? "").replace(/^\$/, "").toUpperCase();
}

/** True when this event brick should start for the incoming event. */
export function eventMatches(block: Block, event: ProgramEvent): boolean {
  if (event.blockId && event.blockId !== block.id) return false;
  const f = block.fields;
  switch (block.type) {
    case "on_buy":
      return event.type === "buy" && sameToken(f.token, event.token) && (event.amountUsd ?? 0) >= Number(f.minUsd);
    case "on_sell":
      return event.type === "sell" && sameToken(f.token, event.token) && (event.amountUsd ?? 0) >= Number(f.minUsd);
    case "on_volume": {
      if (event.type !== "volume" || !sameToken(f.token, event.token) || event.volume === undefined) return false;
      const threshold = Number(f.threshold);
      return (event.previousVolume ?? 0) < threshold && event.volume >= threshold;
    }
    case "on_holders": {
      if (event.type !== "holders" || !sameToken(f.token, event.token) || event.holders === undefined) return false;
      const count = Number(f.count);
      return (event.previousHolders ?? 0) < count && event.holders >= count;
    }
    case "on_timer":
      return event.type === "timer";
    case "on_webhook":
      return event.type === "webhook" && event.name === f.name;
    case "on_manual":
      return event.type === "manual";
    default:
      return false;
  }
}

function toText(value: Value): string {
  return value === null ? "" : String(value);
}

export async function runProgram(ws: Workspace, event: ProgramEvent, options: RunOptions): Promise<Receipt> {
  const { services } = options;
  const limits: Limits = { ...DEFAULT_LIMITS, ...options.limits };
  const settings: RunSettings = { ...DEFAULT_SETTINGS, ...options.settings };
  const startedAt = services.now();

  const steps: Step[] = [];
  const effects: Effect[] = [];
  const variables: Record<string, Value> = {};
  const agents = new Map<string, AgentState>();
  let stepCount = 0;
  let usedDemoData = false;

  const { valid, issues } = validate(ws, limits);
  const finish = async (outcome: Outcome, error?: Receipt["error"]): Promise<Receipt> => ({
    runId: newId(),
    programVersion: options.programVersion ?? 1,
    programHash: await hashProgram(ws),
    trigger: event,
    startedAt,
    finishedAt: services.now(),
    outcome,
    steps,
    effects,
    variables,
    issues,
    error,
    usedDemoData,
  });

  if (!valid) {
    const first = issues.find((i) => i.severity === "error")!;
    return finish("invalid", { blockId: first.blockId, message: first.message });
  }

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), limits.timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout.signal]) : timeout.signal;

  const record = (step: Step) => {
    steps.push(step);
    options.onStep?.(step);
  };

  const checkpoint = () => {
    if (options.signal?.aborted) throw new RunHalt("stopped", "The run was stopped.");
    if (timeout.signal.aborted) throw new RunHalt("timeout", `The run took longer than ${limits.timeoutMs / 1000} s.`);
    if (++stepCount > limits.maxSteps) {
      throw new RunHalt("failure", `The run used more than ${limits.maxSteps} steps.`);
    }
  };

  const get = (id: string): Block => ws.blocks[id];

  const placeholders = (): Record<string, Value> => ({
    ...placeholdersFromEvent(),
    name: event.name ?? null,
    ...event.payload,
    ...variables,
  });

  const fill = (template: string): string => {
    const values = placeholders();
    return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
      values[key] === undefined || values[key] === null ? whole : String(values[key]),
    );
  };

  const numberOf = (value: Value, block: Block, what: string): number => {
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    if (!Number.isFinite(n)) throw new BrickError(block.id, `"${what}" is not a number.`);
    return n;
  };

  const tokenStats = async (block: Block): Promise<TokenStats> => {
    const field = String(block.fields.token ?? "ANY").trim();
    const symbol = (field === "" || field.toUpperCase() === "ANY" ? (event.token ?? "") : field).replace(/^\$/, "");
    if (!symbol) throw new BrickError(block.id, "No token: set one on the brick or use an event that has a token.");
    let stats: TokenStats;
    try {
      stats = await services.market.getToken(symbol);
    } catch (cause) {
      throw new BrickError(block.id, `Market data failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
    if (stats.demo) {
      if (settings.liveDataOnly) throw new BrickError(block.id, "Only demo market data is available; cloud agents never act on demo data.");
      usedDemoData = true;
    }
    return stats;
  };

  const stat = async (block: Block, key: "price" | "volume24h" | "holders" | "liquidity" | "marketCap") => {
    const value = (await tokenStats(block))[key];
    if (value === null) throw new BrickError(block.id, `The market data provider does not report ${key} for this token.`);
    return value;
  };

  const agentOf = (block: Block): AgentState => {
    const name = String(block.fields.name);
    const agent = agents.get(name);
    if (!agent) throw new BrickError(block.id, `Agent "${name}" has not been created yet. Add a "create agent" brick first.`);
    return agent;
  };

  const askAi = async (block: Block, prompt: string): Promise<string> => {
    try {
      const reply = await services.ai.text(prompt);
      if (reply.demo) usedDemoData = true;
      return reply.text;
    } catch (cause) {
      throw new BrickError(block.id, `AI text failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  };

  const agentPrompt = (agent: AgentState, task: string) =>
    `You are ${agent.name}, a ${agent.role}. Tone: ${agent.mood}. ${agent.instructions}\n` +
    `Event: ${JSON.stringify(event)}\n${task}\nReply with one or two short sentences. Never give financial advice.`;

  const input = (block: Block, name: string): Promise<Value> => {
    const childId = block.inputs[name];
    return childId ? evaluate(get(childId)) : Promise.resolve(null);
  };

  /** Values are evaluated just in time, when the brick that holds them runs. */
  const evaluate = async (block: Block): Promise<Value> => {
    checkpoint();
    try {
      const output = await compute(block);
      record({ blockId: block.id, type: block.type, status: "executed", output });
      return output;
    } catch (cause) {
      if (cause instanceof BrickError && cause.blockId === block.id) {
        record({ blockId: block.id, type: block.type, status: "failed", error: cause.message });
      }
      throw cause;
    }
  };

  const compute = async (block: Block): Promise<Value> => {
    const f = block.fields;
    switch (block.type) {
      case "number":
        return Number(f.value);
      case "boolean":
        return f.value === "true";
      case "text":
        return String(f.value);
      case "message":
        return fill(String(f.template));
      case "get_var": {
        const name = String(f.name);
        if (!(name in variables)) throw new BrickError(block.id, `Variable "${name}" has not been set.`);
        return variables[name];
      }
      case "event_field": {
        const value = placeholdersFromEvent()[String(f.field)];
        if (value === null || value === undefined) {
          throw new BrickError(block.id, `This event has no "${String(f.field)}".`);
        }
        return value;
      }
      case "program_enabled":
        return settings.enabled;
      case "timestamp":
        return services.now();
      case "join_text":
        return toText(await input(block, "a")) + toText(await input(block, "b"));
      case "compare": {
        const a = await input(block, "a");
        const b = await input(block, "b");
        if (f.op === "=") return a === b || toText(a) === toText(b);
        if (f.op === "≠") return !(a === b || toText(a) === toText(b));
        const x = numberOf(a, block, "a");
        const y = numberOf(b, block, "b");
        return f.op === ">" ? x > y : f.op === "<" ? x < y : f.op === "≥" ? x >= y : x <= y;
      }
      case "logic_and":
        return (await input(block, "a")) === true && (await input(block, "b")) === true;
      case "logic_or":
        return (await input(block, "a")) === true || (await input(block, "b")) === true;
      case "logic_not":
        return (await input(block, "value")) !== true;
      case "math": {
        const a = numberOf(await input(block, "a"), block, "a");
        const b = numberOf(await input(block, "b"), block, "b");
        if ((f.op === "÷" || f.op === "%") && b === 0) throw new BrickError(block.id, "Cannot divide by zero.");
        return f.op === "+" ? a + b : f.op === "-" ? a - b : f.op === "×" ? a * b : f.op === "÷" ? a / b : a % b;
      }
      case "token_price":
        return stat(block, "price");
      case "token_volume":
        return stat(block, "volume24h");
      case "token_holders":
        return stat(block, "holders");
      case "token_liquidity":
        return stat(block, "liquidity");
      case "token_market_cap":
        return stat(block, "marketCap");
      case "agent_recall": {
        const agent = agentOf(block);
        return services.memory.get(agent.name, String(f.key));
      }
      case "agent_summarize": {
        const agent = agentOf(block);
        return askAi(block, agentPrompt(agent, `Write about ${String(f.subject)}.`));
      }
      case "agent_ask": {
        const agent = agentOf(block);
        return askAi(block, agentPrompt(agent, `Question: ${toText(await input(block, "question"))}`));
      }
      case "ai_write":
        return askAi(block, toText(await input(block, "prompt")));
      default:
        throw new BrickError(block.id, `"${block.type}" does not produce a value.`);
    }
  };

  const placeholdersFromEvent = (): Record<string, Value> => ({
    amount: event.amountUsd ?? null,
    price: event.price ?? null,
    wallet: event.wallet ?? null,
    side: event.type === "buy" || event.type === "sell" ? event.type : null,
    token: event.token ?? null,
    volume: event.volume ?? null,
    holders: event.holders ?? null,
  });

  /** Marks a stack that was not taken (an untaken branch, or bricks after a failure) as skipped. */
  const skip = (id: string | null) => {
    for (let block = id ? get(id) : undefined; block; block = block.next ? get(block.next) : undefined) {
      record({ blockId: block.id, type: block.type, status: "skipped" });
      for (const slot of Object.values(block.slots)) skip(slot);
    }
  };

  const runStack = async (id: string | null): Promise<void> => {
    for (let block = id ? get(id) : undefined; block; block = block.next ? get(block.next) : undefined) {
      if (block.disabled) {
        record({ blockId: block.id, type: block.type, status: "skipped" });
        continue;
      }
      checkpoint();
      try {
        await execute(block);
      } catch (cause) {
        if (cause instanceof BrickError) {
          if (cause.blockId === block.id) {
            record({ blockId: block.id, type: block.type, status: "failed", error: cause.message });
          }
          // EX-5: an error stops the stack; everything after it is shown as skipped.
          skip(block.next);
        }
        throw cause;
      }
      record({ blockId: block.id, type: block.type, status: "executed" });
    }
  };

  const execute = async (block: Block): Promise<void> => {
    const f = block.fields;
    switch (block.type) {
      case "if":
      case "if_else": {
        const taken = (await input(block, "condition")) === true;
        if (taken) {
          skip(block.slots.else ?? null);
          await runStack(block.slots.then);
        } else {
          skip(block.slots.then);
          await runStack(block.slots.else ?? null);
        }
        return;
      }
      case "repeat": {
        const times = Math.min(Math.max(0, Math.floor(Number(f.times))), limits.maxRepeat);
        for (let i = 0; i < times; i++) await runStack(block.slots.body);
        return;
      }
      case "wait": {
        const ms = Math.min(Math.max(0, Number(f.seconds) * 1000), limits.maxWaitMs);
        if (!settings.instantWaits && ms > 0) await services.sleep(ms, signal);
        return;
      }
      case "stop":
        record({ blockId: block.id, type: block.type, status: "executed" });
        throw new StopStack();
      case "set_var":
        variables[String(f.name)] = await input(block, "value");
        return;
      case "change_var": {
        const name = String(f.name);
        const current = name in variables ? numberOf(variables[name], block, name) : 0;
        variables[name] = current + numberOf(await input(block, "by"), block, "by");
        return;
      }
      case "agent_create": {
        const name = String(f.name);
        agents.set(name, { name, role: String(f.role), mood: "friendly", instructions: "" });
        effects.push({ kind: "agent", blockId: block.id, name, role: String(f.role) });
        return;
      }
      case "agent_personality":
        agentOf(block).mood = String(f.mood);
        return;
      case "agent_instructions":
        agentOf(block).instructions = String(f.instructions);
        return;
      case "agent_remember": {
        const agent = agentOf(block);
        await services.memory.set(agent.name, String(f.key), await input(block, "value"));
        return;
      }
      case "agent_decide": {
        const agent = agentOf(block);
        const reason = toText(await input(block, "reason"));
        effects.push({ kind: "decision", blockId: block.id, agent: agent.name, decision: String(f.decision), reason });
        return;
      }
      case "prepare_buy":
      case "prepare_sell": {
        const usd = numberOf(await input(block, "usd"), block, "usd");
        if (usd <= 0) throw new BrickError(block.id, "The amount must be more than zero.");
        if (usd > settings.previewLimitUsd) {
          throw new BrickError(block.id, `$${usd} is above your preview limit of $${settings.previewLimitUsd}.`);
        }
        const field = String(f.token ?? "ANY").trim();
        const token = field === "" || field.toUpperCase() === "ANY" ? (event.token ?? "") : field;
        if (!token) throw new BrickError(block.id, "No token: set one on the brick or use an event that has a token.");
        const side = block.type === "prepare_buy" ? "buy" : "sell";
        if (settings.liveDataOnly) {
          const chain = /^0x[a-f\d]{40}$/i.test(token)
            ? "elysium"
            : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(token)
              ? "solana"
              : null;
          if (!chain) throw new BrickError(block.id, "Live buy/sell proposals need a token contract or mint address.");
          if (!event.sourceId) throw new BrickError(block.id, "A stable live trade id is required before creating an approval.");
          effects.push({
            kind: "trade-proposal",
            blockId: block.id,
            chain,
            side,
            token,
            usd,
            sourceId: event.sourceId,
          });
        } else {
          effects.push({ kind: "tx-preview", blockId: block.id, side, token, usd });
        }
        return;
      }
      case "propose_transfer": {
        const sol = numberOf(await input(block, "sol"), block, "sol");
        const to = fill(String(f.to));
        if (!isSolanaAddress(to)) throw new BrickError(block.id, `"${to}" is not a Solana wallet address.`);
        if (sol <= 0) throw new BrickError(block.id, "The amount must be more than zero.");
        // SOL-6: a proposal above the limit is never created.
        if (sol > settings.transferLimitSol) {
          throw new BrickError(block.id, `${sol} SOL is above the agent transfer limit of ${settings.transferLimitSol} SOL.`);
        }
        effects.push({ kind: "transfer-proposal", blockId: block.id, to, sol, memo: fill(String(f.memo ?? "")) });
        return;
      }
      case "post_feed":
        effects.push({ kind: "feed", blockId: block.id, text: toText(await input(block, "message")) });
        return;
      case "alert":
        effects.push({ kind: "alert", blockId: block.id, level: String(f.level), text: toText(await input(block, "message")) });
        return;
      case "create_task":
        effects.push({ kind: "task", blockId: block.id, title: toText(await input(block, "title")) });
        return;
      case "notify":
        effects.push({ kind: "notify", blockId: block.id, text: toText(await input(block, "message")) });
        return;
      case "log":
        effects.push({ kind: "log", blockId: block.id, text: toText(await input(block, "message")) });
        return;
      case "record_result":
        effects.push({ kind: "record", blockId: block.id, status: String(f.status), note: toText(await input(block, "note")) });
        return;
      case "send_webhook": {
        const body = toText(await input(block, "body"));
        const url = String(f.url);
        let result;
        try {
          result = await services.webhooks.send(url, body);
        } catch (cause) {
          throw new BrickError(block.id, `Webhook failed: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
        if (!result.delivered && !result.simulated) {
          throw new BrickError(block.id, `Webhook was not delivered${result.status ? ` (HTTP ${result.status})` : ""}.`);
        }
        effects.push({ kind: "webhook", blockId: block.id, url, delivered: result.delivered, simulated: result.simulated });
        return;
      }
      default:
        throw new BrickError(block.id, `"${getBrick(block.type)?.label ?? block.type}" cannot run as a step.`);
    }
  };

  // EX-2: run every enabled event brick that matches, each stack top to bottom.
  const starts = ws.roots
    .map((root) => get(root.id))
    .filter((block) => block && !block.disabled && getBrick(block.type)?.shape === "event" && eventMatches(block, event));

  if (starts.length === 0) {
    clearTimeout(timer);
    return finish("no-match");
  }

  let failure: Receipt["error"];
  try {
    for (const start of starts) {
      record({ blockId: start.id, type: start.type, status: "executed" });
      try {
        await runStack(start.next);
      } catch (cause) {
        if (cause instanceof StopStack) continue;
        if (cause instanceof BrickError) {
          failure ??= { blockId: cause.blockId, message: cause.message };
          continue;
        }
        throw cause;
      }
    }
  } catch (cause) {
    if (cause instanceof RunHalt) return finish(cause.outcome, { blockId: null, message: cause.message });
    // A sleep interrupted by the timeout or by cancellation rejects with the abort reason.
    if (options.signal?.aborted) return finish("stopped", { blockId: null, message: "The run was stopped." });
    if (timeout.signal.aborted) {
      return finish("timeout", { blockId: null, message: `The run took longer than ${limits.timeoutMs / 1000} s.` });
    }
    throw cause;
  } finally {
    clearTimeout(timer);
  }

  return failure ? finish("failure", failure) : finish("success");
}
