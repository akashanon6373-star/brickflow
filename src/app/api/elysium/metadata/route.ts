import { fail, rateLimit, route } from "@/server/http";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MONTRA_API = "https://api.montramarkets.xyz";

function requireFormText(form: FormData, key: string, maxLength: number, required = false) {
  const value = form.get(key);
  if (value === null && !required) return "";
  if (typeof value !== "string") fail(400, `"${key}" must be text.`);
  const trimmed = value.trim();
  if (required && !trimmed) fail(400, `"${key}" is required.`);
  if (trimmed.length > maxLength) fail(400, `"${key}" is too long.`);
  return trimmed;
}

async function postJson(url: string, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (cause) {
    fail(502, `Montra metadata service is unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    fail(502, "Montra metadata service returned an unreadable response.");
  }
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : response.statusText;
    fail(502, `Montra metadata upload failed: ${message}`);
  }
  return body;
}

export const POST = route(async (request) => {
  rateLimit(request, "montra-metadata", 10);
  const form = await request.formData();
  const image = form.get("logo");
  if (!(image instanceof File)) fail(400, "Choose a token logo image.");
  if (!IMAGE_TYPES.has(image.type)) fail(400, "Logo must be JPG, PNG, WEBP or GIF.");
  if (image.size > 2 * 1024 * 1024) fail(400, "Montra token logos must be 2 MB or smaller.");

  const name = requireFormText(form, "name", 32, true);
  const symbol = requireFormText(form, "symbol", 10, true);
  const description = requireFormText(form, "description", 500);
  const website = requireFormText(form, "website", 200);
  const twitter = requireFormText(form, "twitter", 100);
  const telegram = requireFormText(form, "telegram", 100);

  const imageResult = await postJson(`${MONTRA_API}/api/metadata/image`, {
    method: "POST",
    headers: { "content-type": image.type },
    body: await image.arrayBuffer(),
  });
  if (typeof imageResult !== "object" || imageResult === null || !("uri" in imageResult) || typeof imageResult.uri !== "string") {
    fail(502, "Montra did not return a token image URI.");
  }
  if (!/^(https:\/\/|ipfs:\/\/)\S+$/.test(imageResult.uri)) fail(502, "Montra returned an invalid token image URI.");

  const metadataResult = await postJson(`${MONTRA_API}/api/metadata`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name,
      symbol,
      description,
      image: imageResult.uri,
      website,
      twitter,
      telegram,
    }),
  });
  if (typeof metadataResult !== "object" || metadataResult === null || !("uri" in metadataResult) || typeof metadataResult.uri !== "string") {
    fail(502, "Montra did not return a token metadata URI.");
  }
  if (!/^(https:\/\/|ipfs:\/\/)\S+$/.test(metadataResult.uri)) fail(502, "Montra returned an invalid token metadata URI.");
  return { logo: imageResult.uri, metadataURI: metadataResult.uri };
});
