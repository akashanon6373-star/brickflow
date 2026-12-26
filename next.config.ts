import type { NextConfig } from "next";

// SEC headers that are safe to apply on every response. frame-ancestors 'none' blocks
// clickjacking of the wallet-connect screens; object-src 'none' and base-uri 'self' remove
// common XSS escalation paths. Scripts/styles keep 'unsafe-inline' because Next's static
// hydration uses inline data; the project's PPR (cacheComponents) is incompatible with
// per-request nonce CSPs, so a nonce-based proxy is intentionally not used.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https: http:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The on-disk dev cache kept serving stale stylesheets after edits, so the dev server starts clean each time.
  experimental: { turbopackFileSystemCacheForDev: false },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  headers: () => [
    {
      source: "/:path*",
      headers: securityHeaders,
    },
  ],
  // public/token-links.js fetches "/token.json"; the actual data lives at the repo root so the
  // client-sites-bot (which always writes to a fixed "token.json" path) can edit it directly.
  rewrites: async () => [{ source: "/token.json", destination: "/api/token" }],
};

export default nextConfig;
