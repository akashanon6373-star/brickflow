"use client";

import { Keypair, Transaction } from "@solana/web3.js";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

declare global {
  interface Window {
    solana?: {
      isConnected?: boolean;
      publicKey?: { toString(): string };
      connect(): Promise<{ publicKey: { toString(): string } }>;
      signTransaction(transaction: Transaction): Promise<Transaction>;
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

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function SolanaLaunch() {
  const [payer, setPayer] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [metadataUri, setMetadataUri] = useState("");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [twitter, setTwitter] = useState("");
  const [telegram, setTelegram] = useState("");
  const [logo, setLogo] = useState("");
  const [selectedLogo, setSelectedLogo] = useState<File | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [signature, setSignature] = useState("");
  const [verified, setVerified] = useState<Record<string, unknown> | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [availableNetworks, setAvailableNetworks] = useState<string[]>([]);
  const [creatorFee, setCreatorFee] = useState("");
  const mintKey = useRef<Keypair | null>(null);

  // The server tells us which networks are unlocked, so the picker never offers a locked one.
  useEffect(() => {
    void fetch("/api/solana/wallet", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (Array.isArray(data.availableClusters)) setAvailableNetworks(data.availableClusters);
      })
      .catch(() => {});
  }, []);

  const clearMintKey = () => {
    mintKey.current?.secretKey.fill(0);
    mintKey.current = null;
  };

  const invalidateMetadata = () => {
    clearMintKey();
    setMetadataUri("");
    setLogo("");
    setPrepared((current) => signature ? current : null);
  };

  const connect = useCallback(async () => {
    setProblem("");
    if (!window.solana) {
      setProblem("Install a Solana wallet such as Phantom or Solflare, then reconnect.");
      return;
    }
    try {
      const result = await window.solana.connect();
      setPayer(result.publicKey.toString());
      clearMintKey();
      setPrepared(null);
      setSignature("");
      setVerified(null);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Wallet connection was cancelled.");
    }
  }, []);

  const uploadLogo = async () => {
    if (!selectedLogo) return;
    setProblem("");
    setLogoUploading(true);
    setMetadataUri("");
    setLogo("");
    try {
      const form = new FormData();
      form.set("logo", selectedLogo);
      form.set("name", name);
      form.set("symbol", symbol);
      form.set("description", description);
      form.set("website", website);
      form.set("twitter", twitter);
      form.set("telegram", telegram);
      const response = await fetch("/api/solana/metadata", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not upload Pump.fun metadata.");
      setMetadataUri(data.metadataUri);
      setLogo(data.imageUri || "");
      setSelectedLogo(null);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not upload Pump.fun metadata.");
    } finally {
      setLogoUploading(false);
    }
  };

  const prepare = async (event: FormEvent) => {
    event.preventDefault();
    setProblem("");
    if (signature && verified?.verified !== true) {
      setProblem("Check the pending transaction before preparing another launch.");
      return;
    }
    setVerified(null);
    setSignature("");
    setPrepared(null);
    if (!payer) {
      setProblem("Connect a Solana wallet first.");
      return;
    }
    if (!metadataUri) {
      setProblem("Upload your final logo and metadata to Pump.fun before preparing the launch.");
      return;
    }
    setBusy(true);
    try {
      clearMintKey();
      const mint = Keypair.generate();
      mintKey.current = mint;
      const feeBps = creatorFee.trim() === "" ? 0 : Math.round((Number(creatorFee) * 100) || 0);
      const response = await fetch("/api/solana/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "launch",
          payer,
          mint: mint.publicKey.toBase58(),
          name,
          symbol,
          uri: metadataUri,
          ...(feeBps > 0 ? { creatorFeeBps: feeBps } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not prepare the Pump.fun launch.");
      setPrepared(data);
    } catch (cause) {
      clearMintKey();
      setProblem(cause instanceof Error ? cause.message : "Could not prepare the Pump.fun launch.");
    } finally {
      setBusy(false);
    }
  };

  const signAndDeploy = async () => {
    if (!prepared?.transaction || !prepared.intent || !window.solana || !mintKey.current) {
      setProblem("Prepare the launch again to restore its local mint key.");
      return;
    }
    setProblem("");
    setBusy(true);
    try {
      const bytes = Uint8Array.from(atob(prepared.transaction), (character) => character.charCodeAt(0));
      const transaction = Transaction.from(bytes);
      transaction.partialSign(mintKey.current);
      const signed = await window.solana.signTransaction(transaction);
      const response = await fetch("/api/solana/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signedTransaction: toBase64(signed.serialize()), intent: prepared.intent }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "The launch was not accepted.");
      clearMintKey();
      setSignature(data.signature);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "The launch was not completed.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!signature || !prepared?.intent) return;
    setBusy(true);
    setProblem("");
    try {
      const response = await fetch("/api/solana/verify-launch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signature, intent: prepared.intent }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not verify the launch.");
      setVerified(data);
      if (data.state === "failed") {
        setSignature("");
        setPrepared(null);
      }
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not verify the launch.");
    } finally {
      setBusy(false);
    }
  };

  const editSocial = (setter: (value: string) => void, value: string) => {
    setter(value);
    invalidateMetadata();
  };

  return (
    <div className="card launch-form-card">
      <div className="launch-form-heading">
        <div>
          <p className="eyebrow">Solana · Pump.fun</p>
          <h2 className="launch-section-title">Token details</h2>
        </div>
        <button type="button" className="btn btn-sm launch-connect" onClick={() => void connect()}>
          {payer ? `Connected ${payer.slice(0, 5)}…${payer.slice(-4)}` : "Connect wallet"}
        </button>
      </div>
      <p className="launch-form-copy">Upload your final coin details, review the Pump.fun transaction, then sign on Solana mainnet.</p>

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
                onChange={(event) => editSocial(setName, event.target.value)}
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
                onChange={(event) => editSocial(setSymbol, event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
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
                accept="image/png,image/jpeg,image/gif"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    invalidateMetadata();
                    setSelectedLogo(file);
                  }
                  event.target.value = "";
                }}
              />
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5v4h14v-4" />
              </svg>
              <span>{selectedLogo?.name ?? (metadataUri ? "Logo uploaded to Pump.fun" : "PNG, JPG or GIF · max 15 MB")}</span>
              <span className="launch-browse">Browse files</span>
            </label>
            <button
              type="button"
              className="btn btn-sm launch-upload-button"
              disabled={!selectedLogo || !name.trim() || !symbol || logoUploading}
              onClick={() => void uploadLogo()}
            >
              {logoUploading ? "Uploading…" : metadataUri ? "Uploaded to Pump.fun" : "Upload logo & metadata"}
            </button>
          </div>
        </div>
        {(logo || logoUploading) && (
          <div className="launch-upload-result">
            {logo ? <img src={logo} alt="Uploaded token logo" className="h-16 w-16 rounded-full object-cover" /> : <div className="h-16 w-16 rounded-full border border-dashed border-rule" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{logoUploading ? "Uploading to Pump.fun…" : "Logo and metadata uploaded"}</p>
              {metadataUri && <p className="mono mt-1 max-w-[240px] truncate text-xs text-muted">{metadataUri}</p>}
            </div>
          </div>
        )}
        <label className="launch-label launch-description-field">
          Description
          <textarea
            className="field mt-2 launch-description"
            placeholder="What is your coin about? The story, the meme, the community."
            value={description}
            maxLength={1000}
            onChange={(event) => editSocial(setDescription, event.target.value)}
          />
          <span className="launch-character-count">{description.length}/1000</span>
        </label>
        <div className="launch-social-fields">
          <label className="launch-label">
            Website
            <input className="field mt-2" placeholder="https://" value={website} onChange={(event) => editSocial(setWebsite, event.target.value)} />
          </label>
          <label className="launch-label">
            X / Twitter
            <input className="field mt-2" placeholder="@handle" value={twitter} onChange={(event) => editSocial(setTwitter, event.target.value)} />
          </label>
          <label className="launch-label">
            Telegram
            <input className="field mt-2" placeholder="t.me/community" value={telegram} onChange={(event) => editSocial(setTelegram, event.target.value)} />
          </label>
        </div>
        <div className="launch-advanced">
          <details className="launch-advanced-details">
            <summary>Advanced launch options</summary>
            <div className="launch-advanced-grid">
              <label className="launch-label">
                Creator fee (% of each trade)
                <input
                  className="field mt-2"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="0.1"
                  placeholder="0 = Pump.fun default"
                  value={creatorFee}
                  onChange={(event) => setCreatorFee(event.target.value)}
                />
              </label>
              <div className="launch-label">
                <span>Networks available on this server</span>
                <div className="launch-network-list">
                  {(availableNetworks.length ? availableNetworks : ["devnet", "testnet"]).map((cluster) => (
                    <span key={cluster} className={`launch-network-pill ${cluster === "mainnet-beta" ? "is-mainnet" : ""}`}>
                      {cluster}
                    </span>
                  ))}
                </div>
                <span className="launch-hint">
                  Test SOL transfers and airdrops can target devnet or testnet.
                  Pump.fun token launches always deploy on mainnet-beta.
                </span>
              </div>
            </div>
          </details>
        </div>
        <div className="launch-terms">
          <span>Pump.fun sets supply and decimals</span>
          <span>No initial buy</span>
          <span>Mainnet launch</span>
        </div>
        <button type="submit" className="btn btn-primary launch-submit" disabled={busy || !payer || !metadataUri || Boolean(signature && verified?.verified !== true)}>
          {busy ? "Working…" : "Prepare Pump.fun launch"}
        </button>
      </form>

      {prepared && (
        <div className="mt-6 border border-rule p-4">
          <p className="eyebrow">Review before signing</p>
          <dl className="mt-3 grid gap-2 text-sm">
            {Object.entries(prepared.review).map(([key, value]) => (
              <div key={key} className="flex justify-between gap-4">
                <dt className="text-muted">{key}</dt>
                <dd className="text-right mono">{String(value)}</dd>
              </div>
            ))}
          </dl>
          {prepared.simulation.error && <p className="mt-3 text-sm text-bad">{prepared.simulation.error}</p>}
          <ul className="mt-3 list-disc pl-5 text-sm text-muted">
            {prepared.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
          <button type="button" className="btn btn-primary mt-4" disabled={busy || !prepared.transaction} onClick={() => void signAndDeploy()}>
            {busy ? "Signing…" : "Sign & create on Pump.fun"}
          </button>
        </div>
      )}

      {signature && (
        <div className="mt-6 border border-lime p-4">
          <p className="eyebrow">Transaction sent</p>
          <p className="mono mt-2 break-all text-xs">{signature}</p>
          <button type="button" className="btn btn-sm mt-4" disabled={busy} onClick={() => void verify()}>
            Check on-chain verification
          </button>
        </div>
      )}

      {verified && (
        <div className="mt-4 border border-rule p-4">
          {typeof verified.launchUrl === "string" && (
            <a className="btn btn-sm" href={verified.launchUrl} target="_blank" rel="noreferrer">Open Pump.fun coin</a>
          )}
          <pre className="mt-4 max-h-80 overflow-auto text-xs">{JSON.stringify(verified, null, 2)}</pre>
        </div>
      )}
      {problem && <p role="alert" className="mt-4 alert">{problem}</p>}
    </div>
  );
}
