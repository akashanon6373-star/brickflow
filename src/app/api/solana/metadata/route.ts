import { fail, rateLimit, route } from "@/server/http";

const PUMP_UPLOAD_URL = "https://pump.fun/api/ipfs";
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif"]);

function text(form: FormData, key: string, maximum: number, required = false) {
  const value = form.get(key);
  if (value === null && !required) return "";
  if (typeof value !== "string") fail(400, `"${key}" must be text.`);
  const trimmed = value.trim();
  if (required && !trimmed) fail(400, `"${key}" is required.`);
  if (trimmed.length > maximum) fail(400, `"${key}" is too long.`);
  return trimmed;
}

export const POST = route(async (request) => {
  rateLimit(request, "pump-metadata", 10);
  const form = await request.formData();
  const file = form.get("logo");
  if (!(file instanceof File)) fail(400, "Choose a token logo image.");
  if (!IMAGE_TYPES.has(file.type)) fail(400, "Pump.fun accepts JPG, PNG or GIF images.");
  if (file.size > 15 * 1024 * 1024) fail(400, "Pump.fun token images must be 15 MB or smaller.");

  const name = text(form, "name", 32, true);
  const symbol = text(form, "symbol", 13, true);
  const description = text(form, "description", 1000);
  const website = text(form, "website", 200);
  const twitter = text(form, "twitter", 100);
  const telegram = text(form, "telegram", 100);
  if (!/^[A-Za-z0-9]{1,13}$/.test(symbol)) fail(400, "Ticker must be 1 to 13 letters or numbers.");

  const upload = new FormData();
  upload.set("file", file, file.name);
  upload.set("name", name);
  upload.set("symbol", symbol);
  upload.set("description", description);
  upload.set("website", website);
  upload.set("twitter", twitter);
  upload.set("telegram", telegram);
  upload.set("showName", "true");

  let response: Response;
  try {
    response = await fetch(PUMP_UPLOAD_URL, {
      method: "POST",
      body: upload,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    fail(502, `Pump.fun metadata upload failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    fail(502, "Pump.fun returned an unreadable metadata upload response.");
  }
  if (!response.ok) {
    const message = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
      ? result.error
      : response.statusText;
    fail(502, `Pump.fun metadata upload failed: ${message}`);
  }
  if (typeof result !== "object" || result === null || !("metadataUri" in result) || typeof result.metadataUri !== "string") {
    fail(502, "Pump.fun did not return a metadata URI.");
  }
  if (!/^https:\/\/\S+$/.test(result.metadataUri)) fail(502, "Pump.fun returned an invalid metadata URI.");
  const metadata = "metadata" in result && typeof result.metadata === "object" && result.metadata !== null
    ? result.metadata
    : null;
  const imageUri = metadata && "image" in metadata && typeof metadata.image === "string" ? metadata.image : "";
  return { metadataUri: result.metadataUri, imageUri };
});
