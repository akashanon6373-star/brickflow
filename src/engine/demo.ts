import type { Services, TokenStats, Value } from "./types";

/** Fictional sample tokens. Anything built from these must be labelled DEMO DATA. */
export const DEMO_TOKENS: TokenStats[] = [
  { symbol: "BRIK", price: 0.0042, volume24h: 12_500, holders: 128, liquidity: 48_000, marketCap: 420_000, demo: true },
  { symbol: "STUD", price: 0.31, volume24h: 86_000, holders: 2_310, liquidity: 240_000, marketCap: 3_100_000, demo: true },
  { symbol: "SNAP", price: 0.00009, volume24h: 3_200, holders: 41, liquidity: 9_500, marketCap: 90_000, demo: true },
];

export const demoMarket: Services["market"] = {
  async getToken(symbol) {
    const found = DEMO_TOKENS.find((t) => t.symbol === symbol.toUpperCase());
    if (!found) throw new Error(`"${symbol}" is not one of the demo tokens`);
    return found;
  },
};

/** A rule-based stand-in: no model is called, and the text says so. */
export const demoAi: Services["ai"] = {
  async text(prompt) {
    const subject = prompt.replace(/\s+/g, " ").trim().slice(0, 80);
    return { text: `[DEMO AI] Placeholder text for: ${subject}`, demo: true };
  },
};

export const simulatedWebhooks: Services["webhooks"] = {
  async send() {
    return { delivered: false, simulated: true };
  },
};

export function memoryStore(initial: Record<string, Value> = {}): Services["memory"] & { data: Record<string, Value> } {
  const data = { ...initial };
  return {
    data,
    async get(agent, key) {
      return data[`${agent}:${key}`] ?? null;
    },
    async set(agent, key, value) {
      data[`${agent}:${key}`] = value;
    },
  };
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Zero-configuration services: everything runs locally and is labelled as demo or simulated. */
export function demoServices(overrides: Partial<Services> = {}): Services {
  return {
    market: demoMarket,
    ai: demoAi,
    webhooks: simulatedWebhooks,
    memory: memoryStore(),
    now: () => Date.now(),
    sleep: abortableSleep,
    ...overrides,
  };
}
