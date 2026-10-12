import { fail, rateLimit, route } from "@/server/http";
import { getMarket } from "@/server/market";

/** Lists every configured token, or one token with ?symbol=. `demo: true` means DEMO DATA. */
export const GET = route(async (request) => {
  rateLimit(request, "market", 60);
  const market = getMarket();
  const symbol = new URL(request.url).searchParams.get("symbol");
  const wanted = symbol ? [symbol] : market.symbols();
  try {
    const tokens = await Promise.all(wanted.map((s) => market.service.getToken(s)));
    return { provider: market.provider, demo: market.provider === "demo", tokens };
  } catch (cause) {
    // DA-2: a provider failure is shown as an error, never replaced with made-up numbers.
    fail(502, `Market data is unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
});
