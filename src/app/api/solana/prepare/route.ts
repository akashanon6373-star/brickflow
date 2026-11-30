import { fail, rateLimit, readJson, route } from "@/server/http";
import { prepareLaunch, prepareTransfer } from "@/server/solana/tx";

export const maxDuration = 30;

/** Builds and simulates a transaction on the server, and returns it with a full review for the person to approve. */
export const POST = route(async (request) => {
  rateLimit(request, "solana-prepare", 15);
  const body = await readJson(request);
  if (body.kind === "transfer") {
    // A launch UI may pick a dev/test network; the server re-asserts the mainnet lock.
    return prepareTransfer({ from: body.from, to: body.to, sol: body.sol, cluster: body.cluster });
  }
  if (body.kind === "launch") {
    return prepareLaunch({
      payer: body.payer,
      mint: body.mint,
      name: body.name,
      symbol: body.symbol,
      uri: body.uri,
      creatorFeeBps: body.creatorFeeBps,
    });
  }
  fail(400, '"kind" must be "transfer" or "launch".');
});
