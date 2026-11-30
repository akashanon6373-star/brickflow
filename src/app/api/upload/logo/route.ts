import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fail, rateLimit, route } from "@/server/http";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const POST = route(async (request) => {
  rateLimit(request, "logo-upload", 20);
  const form = await request.formData();
  const file = form.get("logo");
  if (!(file instanceof File)) fail(400, "Choose a logo image.");
  if (!EXTENSIONS[file.type]) fail(400, "Logo must be JPG, PNG, WEBP or GIF.");
  if (file.size > 5 * 1024 * 1024) fail(400, "Logo must be 5 MB or smaller.");

  const bytes = Buffer.from(await file.arrayBuffer());
  const extension = EXTENSIONS[file.type];
  const filename = `${randomUUID()}.${extension}`;
  const directory = path.join(process.cwd(), "public", "uploads");
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, filename), bytes);

  return { url: `/uploads/${filename}` };
});
