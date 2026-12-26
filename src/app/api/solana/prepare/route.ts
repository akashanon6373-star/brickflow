import { fail, rateLimit, readJson, route } from "@/server/http";
import { prepareLaunch, prepareTransfer } from "@/server/solana/tx";

export const maxDuration = 30;

const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX_LOGO_BYTES = 3 * 1024 * 1024;

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value : undefined;
}

async function logoDataUrl(form: FormData): Promise<string> {
  const file = form.get("tokenLogo");
  if (!(file instanceof File)) fail(400, "Choose a token logo image.");
  if (!LOGO_TYPES.has(file.type)) fail(400, "The token logo must be a PNG, JPG, GIF or WebP image.");
  if (file.size > MAX_LOGO_BYTES) fail(400, "The token logo must be 3 MB or smaller.");
  const bytes = Buffer.from(await file.arrayBuffer());
  return `data:${file.type};base64,${bytes.toString("base64")}`;
}

/** Builds and simulates a transaction (or, for a launch, several) on the server, and returns it with a full review for the person to approve. */
export const POST = route(async (request) => {
  rateLimit(request, "solana-prepare", 15);
  const contentType = request.headers.get("content-type") ?? "";

  // A launch carries an image file, so it is posted as multipart form data instead of JSON.
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    if (text(form, "kind") !== "launch") fail(400, '"kind" must be "launch" for a form submission.');
    return prepareLaunch({
      payer: text(form, "payer"),
      name: text(form, "name"),
      symbol: text(form, "symbol"),
      tokenLogo: await logoDataUrl(form),
      description: text(form, "description"),
      twitter: text(form, "twitter"),
      website: text(form, "website"),
      devBuySol: text(form, "devBuySol") ? Number(text(form, "devBuySol")) : undefined,
    });
  }

  const body = await readJson(request);
  if (body.kind === "transfer") {
    // A launch UI may pick a dev/test network; the server re-asserts the mainnet lock.
    return prepareTransfer({ from: body.from, to: body.to, sol: body.sol, cluster: body.cluster });
  }
  fail(400, '"kind" must be "transfer", or "launch" posted as multipart form data.');
});
