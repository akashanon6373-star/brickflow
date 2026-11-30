"use client";

import { Keypair, Transaction } from "@solana/web3.js";
import { useCallback, useRef, useState, type FormEvent } from "react";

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
  const mintKey = useRef<Keypair | null>(null);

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
      const response = await fetch("/api/solana/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "launch", payer, mint: mint.publicKey.toBase58(), name, symbol, uri: metadataUri }),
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
    <div className="card p-5">
      <p className="eyebrow">Solana launch · Pump.fun</p>
      <h2 className="h2 mt-2 text-xl">Launch on Pump.fun</h2>
      <p className="lede mt-3 text-sm">
        Upload your final coin details to Pump.fun, review the create transaction, then sign on Solana mainnet.
      </p>
      <button type="button" className="btn btn-sm mt-4" onClick={() => void connect()}>
        {payer ? `Connected ${payer.slice(0, 5)}…${payer.slice(-4)}` : "Connect Solana wallet"}
      </button>

      <form className="mt-6 grid gap-4" onSubmit={(event) => void prepare(event)}>
        <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Coin name
            <input
              className="field mt-1 normal-case tracking-normal"
              placeholder="Example Coin"
              value={name}
              maxLength={32}
              onChange={(event) => editSocial(setName, event.target.value)}
              required
            />
          </label>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted">
              Token logo (JPG, PNG or GIF)
              <input
                className="field mt-1 normal-case tracking-normal"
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
            </label>
            <button
              type="button"
              className="btn btn-sm mt-2"
              disabled={!selectedLogo || !name.trim() || !symbol || logoUploading}
              onClick={() => void uploadLogo()}
            >
              {logoUploading ? "Uploading…" : metadataUri ? "Uploaded to Pump.fun" : "Upload logo & metadata"}
            </button>
            {selectedLogo && <p className="mt-1 truncate text-xs text-muted">{selectedLogo.name}</p>}
          </div>
        </div>
        {(logo || logoUploading) && (
          <div className="flex items-center gap-3 rounded border border-rule p-3">
            {logo ? <img src={logo} alt="Uploaded token logo" className="h-16 w-16 rounded-full object-cover" /> : <div className="h-16 w-16 rounded-full border border-dashed border-rule" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{logoUploading ? "Uploading to Pump.fun…" : "Logo and metadata uploaded"}</p>
              {metadataUri && <p className="mono mt-1 max-w-[240px] truncate text-xs text-muted">{metadataUri}</p>}
            </div>
          </div>
        )}
        <label className="block text-xs font-bold uppercase tracking-wider text-muted">
          Ticker
          <input
            className="field mt-1 normal-case tracking-normal"
            placeholder="COIN"
            value={symbol}
            maxLength={13}
            onChange={(event) => editSocial(setSymbol, event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            required
          />
        </label>
        <label className="block text-xs font-bold uppercase tracking-wider text-muted">
          Description
          <textarea
            className="field mt-1 min-h-24 normal-case tracking-normal"
            placeholder="Tell holders what this coin is for."
            value={description}
            maxLength={1000}
            onChange={(event) => editSocial(setDescription, event.target.value)}
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Website
            <input className="field mt-1 normal-case tracking-normal" placeholder="https://" value={website} onChange={(event) => editSocial(setWebsite, event.target.value)} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            X / Twitter
            <input className="field mt-1 normal-case tracking-normal" placeholder="@handle" value={twitter} onChange={(event) => editSocial(setTwitter, event.target.value)} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Telegram
            <input className="field mt-1 normal-case tracking-normal" placeholder="t.me/community" value={telegram} onChange={(event) => editSocial(setTelegram, event.target.value)} />
          </label>
        </div>
        <p className="text-xs text-muted">Pump.fun chooses the token supply and decimals. This launch does not make an initial buy.</p>
        <button type="submit" className="btn btn-primary" disabled={busy || !payer || !metadataUri || Boolean(signature && verified?.verified !== true)}>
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
