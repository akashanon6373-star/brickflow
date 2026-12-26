// One-off generator: renders the Mascot brick as real PNG files so the
// client-sites-bot can swap pfp/favicon/banner by overwriting these paths.
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const mascotSvg = `
<svg width="512" height="512" viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">
  <rect x="18" y="34" width="66" height="52" rx="10" fill="#141414" />
  <rect x="24" y="14" width="18" height="16" rx="5" fill="#141414" />
  <rect x="52" y="14" width="18" height="16" rx="5" fill="#141414" />
  <rect x="20" y="10" width="18" height="18" rx="5" fill="#fdbe45" stroke="#141414" stroke-width="4" />
  <rect x="48" y="10" width="18" height="18" rx="5" fill="#fdbe45" stroke="#141414" stroke-width="4" />
  <rect x="12" y="26" width="66" height="54" rx="10" fill="#fff6dc" stroke="#141414" stroke-width="4" />
  <circle cx="33" cy="50" r="4.5" fill="#141414" />
  <circle cx="57" cy="50" r="4.5" fill="#141414" />
  <ellipse cx="25" cy="59" rx="5" ry="3" fill="#ffa8cf" />
  <ellipse cx="65" cy="59" rx="5" ry="3" fill="#ffa8cf" />
  <path d="M38 60 Q45 67 52 60" fill="none" stroke="#141414" stroke-width="4" stroke-linecap="round" />
</svg>`;

mkdirSync("public", { recursive: true });

await sharp(Buffer.from(mascotSvg)).resize(512, 512).png().toFile("public/logo.png");
await sharp(Buffer.from(mascotSvg)).resize(64, 64).png().toFile("public/favicon.png");

const bannerSvg = `
<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#020a18" />
  <text x="600" y="330" font-family="Arial, sans-serif" font-weight="800" font-size="84" fill="#ffffff" text-anchor="middle" letter-spacing="2">BRICKFLOW</text>
  <text x="600" y="390" font-family="Arial, sans-serif" font-weight="600" font-size="28" fill="#cdd6ff" text-anchor="middle" letter-spacing="1">Build your crypto logic. Brick by brick.</text>
</svg>`;

const mascotPng = await sharp(Buffer.from(mascotSvg)).resize(180, 180).png().toBuffer();

await sharp(Buffer.from(bannerSvg))
  .composite([{ input: mascotPng, left: 510, top: 90 }])
  .png()
  .toFile("public/banner.png");

console.log("wrote public/logo.png, public/favicon.png, public/banner.png");
