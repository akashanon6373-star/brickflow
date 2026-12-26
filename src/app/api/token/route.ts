import { NextResponse } from "next/server";
import token from "../../../../token.json";

// The client-sites-bot writes CA/links/name updates straight into the repo-root token.json
// (the file path it expects everywhere), then Vercel redeploys. This route bundles that same
// file at build time and serves it at /token.json, which public/token-links.js fetches.
export function GET() {
  return NextResponse.json(token, { headers: { "Cache-Control": "no-store" } });
}
