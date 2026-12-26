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

interface MontraRow {
  id: number;
  feePercent: number;
}

interface MontraOptions {
  launchEnabled: boolean;
  launchFeeHype: string;
  configs: MontraRow[];
}

/** Fixed Minepad terms: they never change, so they are shown statically. */
const SOLANA_OPTIONS = ["Bonding curve", "Optional initial buy", "Graduates to Meteora", "Mainnet-beta"];

export function Launchpad() {
  const [network, setNetwork] = useState<"solana" | "elysium">("solana");
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [montra, setMontra] = useState<MontraOptions | null>(null);
  const [montraProblem, setMontraProblem] = useState("");

  useEffect(() => {
    void fetch("/api/status", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => setIntegrations(data.integrations ?? []));
  }, []);

  // The launch card previews Montra's live HYPE launch rows, the same list the form offers.
  useEffect(() => {
    let active = true;
    void fetch("/api/elysium/configs", { cache: "no-store" })
      .then((response) =>
        response.json().then((data) => {
          if (!active) return;
          if (!response.ok) {
            setMontraProblem(data.error ?? "Montra launch rows unavailable.");
            return;
          }
          setMontra(data);
        }),
      )
      .catch(() => active && setMontraProblem("Could not load Montra launch options."));
    return () => {
      active = false;
    };
  }, []);

  const solana = integrations.find((item) => item.id === "solana");
  const elysium = integrations.find((item) => item.id === "elysium");

  const montraOptions: string[] = montra
    ? montra.launchEnabled
      ? [
          ...montra.configs.slice(0, 3).map((row) => `Row ${row.id} · ${row.feePercent}% fee`),
          montra.configs.length > 3 ? `+${montra.configs.length - 3} more rows` : "",
          montra.configs.length === 0 ? "No HYPE rows yet" : "",
          `Launch fee ${montra.launchFeeHype} HYPE`,
        ].filter(Boolean)
      : ["Launches paused by Montra"]
    : montraProblem
      ? [montraProblem]
      : ["Loading Montra rows…"];

  const statusPill = (state: Integration["state"] | undefined) =>
    state === "working" ? "is-ready" : "is-configure";
  const statusLabel = (state: Integration["state"] | undefined) =>
    state === "working" ? "Ready" : "Configure";

  return (
    <div className="launchpad">
      <div className="launch-network-switch" aria-label="Choose launch platform">
        <button
          type="button"
          className={`launch-network-option ${network === "solana" ? "is-selected" : ""}`}
          aria-pressed={network === "solana"}
          onClick={() => setNetwork("solana")}
        >
          <span className="launch-network-copy">
            <span className="eyebrow">Chain 01</span>
            <strong>Solana</strong>
            <small>Minepad · bonding curve · SPL</small>
            <span className="launch-network-options">
              {SOLANA_OPTIONS.map((option) => (
                <span key={option} className="launch-network-option-pill">{option}</span>
              ))}
            </span>
          </span>
          <span className="launch-network-actions">
            {network === "solana" && <span className="launch-selection-badge">Selected</span>}
            <span className={`launch-status ${statusPill(solana?.state)}`}>{statusLabel(solana?.state)}</span>
          </span>
        </button>
        <button
          type="button"
          className={`launch-network-option ${network === "elysium" ? "is-selected" : ""}`}
          aria-pressed={network === "elysium"}
          onClick={() => setNetwork("elysium")}
        >
          <span className="launch-network-copy">
            <span className="eyebrow">Chain 02</span>
            <strong>Elysium</strong>
            <small>Montra · ERC-20 · 18 decimals</small>
            <span className="launch-network-options">
              {montraOptions.map((option) => (
                <span key={option} className="launch-network-option-pill">{option}</span>
              ))}
            </span>
          </span>
          <span className="launch-network-actions">
            {network === "elysium" && <span className="launch-selection-badge">Selected</span>}
            <span className={`launch-status ${statusPill(elysium?.state)}`}>{statusLabel(elysium?.state)}</span>
          </span>
        </button>
      </div>

      {network === "solana" && solana && solana.state !== "working" && (
        <p className="launch-configuration-note">{solana.detail}</p>
      )}
      {network === "elysium" && elysium && elysium.state !== "working" && (
        <p className="launch-configuration-note">{elysium.detail}</p>
      )}

      <div className="launch-form">
        {network === "solana" ? <SolanaLaunch /> : <ElysiumLaunch />}
      </div>

      <ol className="launch-steps">
        {[
          ["01", "Add details"],
          ["02", "Review launch"],
          ["03", "Sign & verify"],
        ].map(([number, label]) => (
          <li key={number}>
            <span>{number}</span>
            <strong>{label}</strong>
          </li>
        ))}
      </ol>
    </div>
  );
}
