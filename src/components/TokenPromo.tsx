"use client";

import { useState } from "react";
import { TOKEN_ADDRESS, TOKEN_URL, X_URL } from "@/lib/token";

type CopyState = "idle" | "copied" | "failed";

export function TokenPromo() {
  const [copyState, setCopyState] = useState<CopyState>("idle");

  async function copyAddress() {
    setCopyState("idle");
    if (!navigator.clipboard?.writeText) {
      setCopyState("failed");
      return;
    }

    try {
      await navigator.clipboard.writeText(TOKEN_ADDRESS);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <div className="card w-full max-w-2xl p-3 text-left sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <p className="eyebrow">BrickFlow token · Elysium</p>
          <p className="mt-2 text-xs font-bold uppercase tracking-wider text-muted">Contract address</p>
          <p className="mono mt-1 break-all text-xs leading-relaxed sm:text-sm">{TOKEN_ADDRESS}</p>
        </div>
        <button type="button" className="btn btn-sm min-h-11 min-w-24 shrink-0 self-start sm:self-auto" onClick={copyAddress}>
          Copy CA
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold sm:mt-4 sm:gap-y-2">
        <a href={TOKEN_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          View on Montra ↗
        </a>
        <a href={X_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Follow on X ↗
        </a>
      </div>
      {copyState === "copied" && (
        <p className="mt-3 text-xs text-lime" role="status">
          Contract address copied.
        </p>
      )}
      {copyState === "failed" && (
        <p className="mt-3 text-xs text-[var(--bad)]" role="alert">
          Could not copy the address. Select it above and copy it manually.
        </p>
      )}
    </div>
  );
}
