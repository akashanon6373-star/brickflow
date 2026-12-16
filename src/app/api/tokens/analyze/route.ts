import { route, readJson, rateLimit, requireString, fail } from "@/server/http";
import { analyzeToken } from "@/server/tracker/analyze";
import { validateMint } from "@/lib/tracker/validation";

/**
 * POST /api/tokens/analyze
 *
 * Body:
 *   {
 *     "mint": "<base58>",        // required
 *     "tokenProgram": "spl"|"token2022"|"unknown",
 *     "poolProgram": "<base58>"|null,
 *     "creationSigner": "<base58>"|null,
 *     "decimals": number
 *   }
 *
 * Returns the identified token profile with honest confidence fields. No live
 * chain fetch in this phase — unverified facts stay empty, never invented.
 */
export const POST = route(async (request) => {
  rateLimit(request, "tokens-analyze", 30);
  const body = await readJson(request);
  const mint = requireString(body, "mint", 64);

  const validated = validateMint(mint);
  if (!validated.valid) {
    fail(400, `Invalid mint: ${validated.reason}`);
  }

  const tokenProgramValue = optionalUnion(body.tokenProgram, ["spl", "token2022", "unknown"] as const, "tokenProgram") ?? "unknown";
  const poolProgram = optionalString(body.poolProgram, 64) ?? null;
  const creationSigner = optionalString(body.creationSigner, 64) ?? null;
  const decimals = clampDecimals(body.decimals);

  const result = await analyzeToken({
    mint,
    tokenProgram: tokenProgramValue,
    poolProgram,
    creationSigner,
    decimals,
    probe: null, // live Helius/RPC lookup is a later phase; keep it honest.
  });

  return {
    profile: result.profile,
    existence: result.existence,
    decoderVersion: result.decoderVersion,
    simulated: true,
  };
});

function optionalString(value: unknown, maxLength: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") fail(400, "Field has the wrong type.");
  if (value.length > maxLength) fail(400, "Field is too long.");
  return value === "" ? null : value;
}

function optionalUnion<T extends string>(
  value: unknown,
  allowed: readonly T[],
  key: string,
): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    fail(400, `"${key}" must be one of ${allowed.join(", ")}.`);
  }
  return value as T;
}

function clampDecimals(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 9) {
    fail(400, `"decimals" must be an integer from 0 to 9.`);
  }
  return value;
}
