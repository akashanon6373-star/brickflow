"use client";

import { Transaction } from "@solana/web3.js";
import { useState, type FormEvent } from "react";

declare global {
  interface Window {
    solana?: {
      isConnected?: boolean;
      publicKey?: { toString(): string };
      connect(): Promise<{ publicKey: { toString(): string } }>;
      signAllTransactions(transactions: Transaction[]): Promise<Transaction[]>;
    };
  }
}

interface Prepared {
  transaction: string | null;
  intent: string | null;
  expiresInSeconds: number;
  review: Record<string, string | number | boolean | null>;
  warnings: string[];
  simulation: { ok: boolean; error: string | null; logs: string[]; unitsConsumed: number | null };
}

interface LaunchPrepared {
  mint: string;
  transactions: Prepared[];
}

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function SolanaLaunch() {
  const [payer, setPayer] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [twitter, setTwitter] = useState("");
  const [devBuySol, setDevBuySol] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState("");
  const [prepared, setPrepared] = useState<LaunchPrepared | null>(null);
  const [signatures, setSignatures] = useState<string[]>([]);
  const [verified, setVerified] = useState<Record<string, unknown> | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const launchDone = prepared !== null && signatures.length === prepared.transactions.length && signatures.length > 0;

  const connect = async () => {
    setProblem("");
    if (!window.solana) {
      setProblem("Install a Solana wallet such as Phantom or Solflare, then reconnect.");
      return;
    }
    try {
      const result = await window.solana.connect();
      setPayer(result.publicKey.toString());
      setPrepared(null);
      setSignatures([]);
      setVerified(null);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Wallet connection was cancelled.");
    }
  };

  const pickLogo = (file: File | null) => {
    setLogoFile(file);
    setLogoPreview(file ? URL.createObjectURL(file) : "");
    setPrepared(null);
  };

  const prepare = async (event: FormEvent) => {
    event.preventDefault();
    setProblem("");
    if (launchDone && verified?.verified !== true) {
      setProblem("Check the pending launch before preparing another one.");
      return;
    }
    setVerified(null);
    setSignatures([]);
    setPrepared(null);
    if (!payer) {
      setProblem("Connect a Solana wallet first.");
      return;
    }
    if (!logoFile) {
      setProblem("Choose a token logo image.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.set("kind", "launch");
      form.set("payer", payer);
      form.set("name", name);
      form.set("symbol", symbol);
      form.set("tokenLogo", logoFile);
      form.set("description", description);
      if (website.trim()) form.set("website", website.trim());
      if (twitter.trim()) form.set("twitter", twitter.trim());
      if (devBuySol.trim()) form.set("devBuySol", devBuySol.trim());
      const response = await fetch("/api/solana/prepare", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not prepare the Minepad launch.");
      setPrepared(data);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not prepare the Minepad launch.");
    } finally {
      setBusy(false);
    }
  };

  const signAndDeploy = async () => {
    if (!prepared || !window.solana) return;
    if (prepared.transactions.some((step) => !step.transaction || !step.intent)) {
      setProblem("One of the launch steps failed simulation. Prepare the launch again.");
      return;
    }
    setProblem("");
    setBusy(true);
    try {
      const unsigned = prepared.transactions.map((step) => Transaction.from(Uint8Array.from(atob(step.transaction!), (c) => c.charCodeAt(0))));
      // One wallet approval covers every step of the launch.
      const signed = await window.solana.signAllTransactions(unsigned);
      const sent: string[] = [];
      for (let i = 0; i < signed.length; i++) {
        const response = await fetch("/api/solana/submit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ signedTransaction: toBase64(signed[i].serialize()), intent: prepared.transactions[i].intent }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(`Step ${i + 1} of ${signed.length}: ${data.error ?? "was not accepted."}`);
        sent.push(data.signature);
        setSignatures([...sent]);
      }
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "The launch was not completed.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!prepared || signatures.length === 0) return;
    setBusy(true);
    setProblem("");
    try {
      const lastIndex = signatures.length - 1;
      const response = await fetch("/api/solana/verify-launch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signature: signatures[lastIndex], intent: prepared.transactions[lastIndex].intent }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not verify the launch.");
      setVerified(data);
      if (data.state === "failed") {
        setSignatures([]);
        setPrepared(null);
      }
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not verify the launch.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card launch-form-card">
      <div className="launch-form-heading">
        <div>
          <p className="eyebrow">Solana · Minepad</p>
          <h2 className="launch-section-title">Token details</h2>
        </div>
        <button type="button" className="btn btn-sm launch-connect" onClick={() => void connect()}>
          {payer ? `Connected ${payer.slice(0, 5)}…${payer.slice(-4)}` : "Connect wallet"}
        </button>
      </div>
      <p className="launch-form-copy">Fill in your coin details, review every Minepad transaction, then sign on Solana mainnet.</p>

      <form className="launch-fields" onSubmit={(event) => void prepare(event)}>
        <div className="launch-identity-grid">
          <div className="launch-identity-fields">
            <label className="launch-label">
              Token name*
              <input
                className="field mt-2"
                placeholder="e.g. Moon Cat"
                value={name}
                maxLength={32}
                onChange={(event) => {
                  setName(event.target.value);
                  setPrepared(null);
                }}
                required
              />
            </label>
            <label className="launch-label">
              Token symbol*
              <input
                className="field mt-2"
                placeholder="e.g. MCAT"
                value={symbol}
                maxLength={13}
                onChange={(event) => {
                  setSymbol(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                  setPrepared(null);
                }}
                required
              />
            </label>
          </div>
          <div className="launch-logo-field">
            <span className="launch-label">Token logo*</span>
            <label className="launch-upload-dropzone">
              <input
                className="launch-file-input"
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                onChange={(event) => {
                  pickLogo(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
              />
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5v4h14v-4" />
              </svg>
              <span>{logoFile?.name ?? "PNG, JPG, GIF or WebP · max 3 MB, square"}</span>
              <span className="launch-browse">Browse files</span>
            </label>
          </div>
        </div>
        {logoPreview && (
          <div className="launch-upload-result">
            <img src={logoPreview} alt="Token logo preview" className="h-16 w-16 rounded-full object-cover" />
            <p className="text-sm font-bold">Logo ready for launch</p>
          </div>
        )}
        <label className="launch-label launch-description-field">
          Description
          <textarea
            className="field mt-2 launch-description"
            placeholder="What is your coin about? The story, the meme, the community."
            value={description}
            maxLength={1000}
            onChange={(event) => {
              setDescription(event.target.value);
              setPrepared(null);
            }}
          />
          <span className="launch-character-count">{description.length}/1000</span>
        </label>
        <div className="launch-social-fields">
          <label className="launch-label">
            Website
            <input
              className="field mt-2"
              placeholder="https://"
              value={website}
              onChange={(event) => {
                setWebsite(event.target.value);
                setPrepared(null);
              }}
            />
          </label>
          <label className="launch-label">
            X / Twitter
            <input
              className="field mt-2"
              placeholder="@handle"
              value={twitter}
              onChange={(event) => {
                setTwitter(event.target.value);
                setPrepared(null);
              }}
            />
          </label>
        </div>
        <div className="launch-advanced">
          <details className="launch-advanced-details">
            <summary>Advanced launch options</summary>
            <div className="launch-advanced-grid">
              <label className="launch-label">
                Initial buy (SOL)
                <input
                  className="field mt-2"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="5"
                  step="0.1"
                  placeholder="0 = no initial buy"
                  value={devBuySol}
                  onChange={(event) => {
                    setDevBuySol(event.target.value);
                    setPrepared(null);
                  }}
                />
              </label>
              <div className="launch-label">
                <span>Launch network</span>
                <div className="launch-network-list">
                  <span className="launch-network-pill is-mainnet">mainnet-beta</span>
                </div>
                <span className="launch-hint">Minepad token launches deploy on mainnet-beta.</span>
              </div>
            </div>
          </details>
        </div>
        <div className="launch-terms">
          <span>Minepad sets supply and the bonding curve</span>
          <span>Optional initial buy, up to 5 SOL</span>
          <span>Mainnet launch</span>
        </div>
        <button type="submit" className="btn btn-primary launch-submit" disabled={busy || !payer || !logoFile || (launchDone && verified?.verified !== true)}>
          {busy ? "Working…" : "Prepare Minepad launch"}
        </button>
      </form>

      {prepared && (
        <div className="mt-6 border border-rule p-4">
          <p className="eyebrow">Review before signing · {prepared.transactions.length} transaction{prepared.transactions.length === 1 ? "" : "s"}</p>
          {prepared.transactions.map((step, index) => (
            <div key={index} className="mt-4 border-t border-rule pt-4 first:mt-0 first:border-0 first:pt-0">
              <dl className="grid gap-2 text-sm">
                {Object.entries(step.review).map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-4">
                    <dt className="text-muted">{key}</dt>
                    <dd className="text-right mono">{String(value)}</dd>
                  </div>
                ))}
              </dl>
              {step.simulation.error && <p className="mt-3 text-sm text-bad">{step.simulation.error}</p>}
              <ul className="mt-3 list-disc pl-5 text-sm text-muted">
                {step.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
              {signatures[index] && <p className="mono mt-2 break-all text-xs text-lime">Sent: {signatures[index]}</p>}
            </div>
          ))}
          {!launchDone && (
            <button type="button" className="btn btn-primary mt-4" disabled={busy} onClick={() => void signAndDeploy()}>
              {busy ? "Signing…" : `Sign & launch on Minepad (${prepared.transactions.length} approval${prepared.transactions.length === 1 ? "" : "s combined into one"})`}
            </button>
          )}
        </div>
      )}

      {launchDone && (
        <div className="mt-6 border border-lime p-4">
          <p className="eyebrow">Launch sent</p>
          <button type="button" className="btn btn-sm mt-4" disabled={busy} onClick={() => void verify()}>
            Check on-chain verification
          </button>
        </div>
      )}

      {verified && (
        <div className="mt-4 border border-rule p-4">
          {typeof verified.launchUrl === "string" && (
            <a className="btn btn-sm" href={verified.launchUrl} target="_blank" rel="noreferrer">
              Open Minepad coin
            </a>
          )}
          <pre className="mt-4 max-h-80 overflow-auto text-xs">{JSON.stringify(verified, null, 2)}</pre>
        </div>
      )}
      {problem && (
        <p role="alert" className="mt-4 alert">
          {problem}
        </p>
      )}
    </div>
  );
}
