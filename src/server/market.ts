import { DEMO_TOKENS, demoMarket } from "@/engine/demo";
import type { Services, TokenStats } from "@/engine/types";
import { env } from "./http";

export interface Market {
  provider: "demo" | "dexscreener";
  service: Services["market"];
  symbols(): string[];
}

/** MARKET_TOKENS is a list of SYMBOL:mintAddress pairs, e.g. "BONK:DezX...,WIF:EKpQ...". */
function configuredTokens(): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const entry of (env("MARKET_TOKENS") ?? "").split(",")) {
    const [symbol, address] = entry.split(":").map((part) => part.trim());
    if (symbol && address) tokens.set(symbol.toUpperCase(), address);
  }
  return tokens;
}

interface DexPair {
  chainId?: string;
  priceUsd?: string;
  volume?: { h24?: number };
  liquidity?: { usd?: number };
  marketCap?: number;
  fdv?: number;
}

const finite = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

async function dexscreenerToken(symbol: string, address: string): Promise<TokenStats> {
  const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`, {
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`DexScreener returned HTTP ${response.status}`);
  const data = (await response.json()) as { pairs?: DexPair[] | null };
  const chain = env("MARKET_CHAIN") ?? "solana";
  const pairs = (data.pairs ?? []).filter((pair) => pair.chainId === chain);
  if (pairs.length === 0) throw new Error(`DexScreener has no ${chain} trading pairs for ${symbol}`);
  // The deepest pool is the most reliable price source.
  const best = pairs.reduce((a, b) => ((b.liquidity?.usd ?? 0) > (a.liquidity?.usd ?? 0) ? b : a));
  return {
    symbol,
    price: finite(best.priceUsd),
    volume24h: finite(pairs.reduce((sum, pair) => sum + (pair.volume?.h24 ?? 0), 0)),
    // DexScreener does not report holder counts; bricks that need them fail rather than guess.
    holders: null,
    liquidity: finite(pairs.reduce((sum, pair) => sum + (pair.liquidity?.usd ?? 0), 0)),
    marketCap: finite(best.marketCap ?? best.fdv),
    demo: false,
  };
}

/** DA-2: live from a configured provider, or labelled demo data. A provider failure is an error, never substitute numbers. */
export function getMarket(): Market {
  const tokens = configuredTokens();
  if (env("MARKET_DATA_PROVIDER") !== "dexscreener" || tokens.size === 0) {
    return { provider: "demo", service: demoMarket, symbols: () => DEMO_TOKENS.map((t) => t.symbol) };
  }
  return {
    provider: "dexscreener",
    symbols: () => [...tokens.keys()],
    service: {
      async getToken(symbol) {
        const key = symbol.replace(/^\$/, "").toUpperCase();
        const address = tokens.get(key);
        if (!address) throw new Error(`"${key}" is not in MARKET_TOKENS`);
        return dexscreenerToken(key, address);
      },
    },
  };
}
