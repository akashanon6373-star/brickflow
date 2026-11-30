"use client";

import { useEffect, useState } from "react";
import { ElysiumLaunch } from "./ElysiumLaunch";
import { SolanaLaunch } from "./SolanaLaunch";

interface Integration {
  id: string;
  name: string;
  state: "working" | "demo" | "not-configured";
  detail: string;
}

export function Launchpad() {
  const [network, setNetwork] = useState<"solana" | "elysium">("solana");
  const [integrations, setIntegrations] = useState<Integration[]>([]);

  useEffect(() => {
    void fetch("/api/status", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => setIntegrations(data.integrations ?? []));
  }, []);

  const solana = integrations.find((item) => item.id === "solana");
  const elysium = integrations.find((item) => item.id === "elysium");
  const active = network === "solana" ? solana : elysium;

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" className={`card text-left p-4 ${network === "solana" ? "border-amber" : ""}`} onClick={() => setNetwork("solana")}>
          <span className="eyebrow">Chain 01</span>
          <span className="mt-2 flex items-center justify-between gap-3">
            <strong className="text-xl">Solana</strong>
            <span className={`tag ${solana?.state === "working" ? "tag-working" : solana?.state === "demo" ? "tag-demo" : "tag-off"}`}>
              {solana?.state === "working" ? "Ready" : solana?.state === "demo" ? "Demo" : "Configure"}
            </span>
          </span>
          <span className="mt-2 block text-sm text-muted">Token-2022 · SPL · Fast finality</span>
        </button>
        <button type="button" className={`card text-left p-4 ${network === "elysium" ? "border-amber" : ""}`} onClick={() => setNetwork("elysium")}>
          <span className="eyebrow">Chain 02</span>
          <span className="mt-2 flex items-center justify-between gap-3">
            <strong className="text-xl">Elysium</strong>
            <span className={`tag ${elysium?.state === "working" ? "tag-working" : "tag-off"}`}>
              {elysium?.state === "working" ? "Ready" : "Configure"}
            </span>
          </span>
          <span className="mt-2 block text-sm text-muted">ERC-20 · EVM · Fixed supply</span>
        </button>
      </div>

      {active && (
        <div className="mt-4 border border-rule p-3 text-sm text-muted">
          <strong className="text-ink">{active.name}:</strong> {active.detail}
        </div>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_320px]">
        <div>{network === "solana" ? <SolanaLaunch /> : <ElysiumLaunch />}</div>
        <aside className="card sticky top-24 p-5">
          <p className="eyebrow">Launch checklist</p>
          <ol className="mt-4 space-y-4 text-sm">
            {[
              ["01", "Connect wallet", "Use a browser wallet on the selected chain."],
              ["02", "Define coin", "Set name, symbol, supply, decimals and metadata."],
              ["03", "Review transaction", "Check authorities, estimated cost and warnings."],
              ["04", "Sign & verify", "Broadcast in your wallet, then confirm on chain."],
            ].map(([number, title, detail]) => (
              <li key={number} className="flex gap-3">
                <span className="mono text-xs text-amber">{number}</span>
                <span>
                  <strong className="block">{title}</strong>
                  <span className="mt-1 block text-xs text-muted">{detail}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-5 border-t border-rule pt-4">
            <p className="text-xs font-bold text-bad">Real launch checklist</p>
            <p className="mt-2 text-xs text-muted">
              Confirm the network and contract data in your wallet. Do not deploy funds you cannot afford to lose.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
