import { fail, rateLimit, readJson, route } from "@/server/http";
import { prepareLaunch, prepareTransfer } from "@/server/solana/tx";

export const maxDuration = 30;

/** Builds and simulates a transaction on the server, and returns it with a full review for the person to approve. */
export const POST = route(async (request) => {
  rateLimit(request, "solana-prepare", 15);
  const body = await readJson(request);
  if (body.kind === "transfer") return prepareTransfer({ from: body.from, to: body.to, sol: body.sol });
  if (body.kind === "launch") {
    return prepareLaunch({
      payer: body.payer,
      name: body.name,
      symbol: body.symbol,
      uri: body.uri,
      decimals: body.decimals,
      supply: body.supply,
      fixedSupply: body.fixedSupply,
      noFreeze: body.noFreeze,
    });
  }
  fail(400, '"kind" must be "transfer" or "launch".');
});
