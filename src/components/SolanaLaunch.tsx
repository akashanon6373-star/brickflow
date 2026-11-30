"use client";

import { Transaction } from "@solana/web3.js";
import { useCallback, useState, type FormEvent } from "react";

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

export function SolanaLaunch() {
  const [payer, setPayer] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [decimals, setDecimals] = useState(6);
  const [supply, setSupply] = useState("");
  const [uri, setUri] = useState("");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [twitter, setTwitter] = useState("");
  const [telegram, setTelegram] = useState("");
  const [logo, setLogo] = useState("");
  const [logoUploading, setLogoUploading] = useState(false);
  const [fixedSupply, setFixedSupply] = useState(true);
  const [noFreeze, setNoFreeze] = useState(true);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [signature, setSignature] = useState("");
  const [verified, setVerified] = useState<Record<string, unknown> | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const connect = useCallback(async () => {
    setProblem("");
    if (!window.solana) {
      setProblem("Install a Solana wallet such as Phantom or Solflare, then reconnect.");
      return;
    }
    try {
      const result = await window.solana.connect();
      setPayer(result.publicKey.toString());
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Wallet connection was cancelled.");
    }
  }, []);

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setProblem("");
    setLogoUploading(true);
    try {
      const form = new FormData();
      form.set("logo", file);
      const response = await fetch("/api/upload/logo", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not upload the logo.");
      setLogo(data.url);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not upload the logo.");
    } finally {
      setLogoUploading(false);
    }
  };

  const prepare = async (event: FormEvent) => {
    event.preventDefault();
    setProblem("");
    setVerified(null);
    setSignature("");
    setPrepared(null);
    if (!payer) {
      setProblem("Connect a Solana wallet first.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/solana/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "launch", payer, name, symbol, uri, decimals, supply, fixedSupply, noFreeze }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not prepare the launch.");
      setPrepared(data);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not prepare the launch.");
    } finally {
      setBusy(false);
    }
  };

  const signAndDeploy = async () => {
    if (!prepared?.transaction || !prepared.intent || !window.solana) return;
    setProblem("");
    setBusy(true);
    try {
      const transaction = Transaction.from(Buffer.from(prepared.transaction, "base64"));
      const signed = await window.solana.signTransaction(transaction);
      const response = await fetch("/api/solana/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signedTransaction: signed.serialize().toString("base64"), intent: prepared.intent }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "The launch was not accepted.");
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
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not verify the launch.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-5">
      <p className="eyebrow">Solana launch</p>
      <h2 className="h2 mt-2 text-xl">Launch a Token-2022 coin</h2>
      <p className="lede mt-3 text-sm">
        Configure the token, review every authority, sign in your wallet, then verify it on chain.
      </p>
      <button type="button" className="btn btn-sm mt-4" onClick={() => void connect()}>
        {payer ? `Connected ${payer.slice(0, 5)}…${payer.slice(-4)}` : "Connect Solana wallet"}
      </button>

      <form className="mt-6 grid gap-4" onSubmit={(event) => void prepare(event)}>
        <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Coin name
            <input className="field mt-1 normal-case tracking-normal" placeholder="Example Coin" value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Token logo
            <input
              className="field mt-1 normal-case tracking-normal"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => void uploadLogo(event.target.files?.[0])}
            />
          </label>
        </div>
        {(logo || logoUploading) && (
          <div className="flex items-center gap-3 rounded border border-rule p-3">
            {logo ? <img src={logo} alt="Uploaded token logo" className="h-16 w-16 rounded-full object-cover" /> : <div className="h-16 w-16 rounded-full border border-dashed border-rule" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{logoUploading ? "Uploading logo…" : "Logo uploaded"}</p>
              {logo && <p className="mono mt-1 max-w-[240px] truncate text-xs text-muted">{logo}</p>}
            </div>
            {logo && (
              <button type="button" className="btn btn-sm" onClick={() => setLogo("")}>
                Remove
              </button>
            )}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Symbol
            <input className="field mt-1 normal-case tracking-normal" placeholder="COIN" value={symbol} onChange={(event) => setSymbol(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} required />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Decimals
            <input className="field mt-1 normal-case tracking-normal" type="number" min={0} max={9} value={decimals} onChange={(event) => setDecimals(Number(event.target.value))} required />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Whole-token supply
            <input className="field mt-1 normal-case tracking-normal" type="text" inputMode="numeric" placeholder="1000000000" value={supply} onChange={(event) => setSupply(event.target.value)} required />
          </label>
        </div>
        <label className="block text-xs font-bold uppercase tracking-wider text-muted">
          Metadata link
          <input className="field mt-1 normal-case tracking-normal" type="url" placeholder="https://example.com/token.json" value={uri} onChange={(event) => setUri(event.target.value)} />
        </label>
        <label className="block text-xs font-bold uppercase tracking-wider text-muted">
          Description
          <textarea className="field mt-1 min-h-24 normal-case tracking-normal" placeholder="Tell holders what this coin is for." value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Website
            <input className="field mt-1 normal-case tracking-normal" placeholder="https://" value={website} onChange={(event) => setWebsite(event.target.value)} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            X / Twitter
            <input className="field mt-1 normal-case tracking-normal" placeholder="@handle" value={twitter} onChange={(event) => setTwitter(event.target.value)} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Telegram
            <input className="field mt-1 normal-case tracking-normal" placeholder="t.me/community" value={telegram} onChange={(event) => setTelegram(event.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="card p-3 text-sm font-bold">
            <input type="checkbox" checked={fixedSupply} onChange={(event) => setFixedSupply(event.target.checked)} className="mr-2" />
            Fixed supply
            <span className="block text-xs font-normal text-muted">Remove mint authority after launch</span>
          </label>
          <label className="card p-3 text-sm font-bold">
            <input type="checkbox" checked={noFreeze} onChange={(event) => setNoFreeze(event.target.checked)} className="mr-2" />
            No freeze authority
            <span className="block text-xs font-normal text-muted">Holders cannot have accounts frozen</span>
          </label>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !payer}>
          {busy ? "Working…" : "Prepare launch"}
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
            {busy ? "Signing…" : "Sign & deploy"}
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
        <pre className="mt-4 max-h-80 overflow-auto border border-rule p-4 text-xs">{JSON.stringify(verified, null, 2)}</pre>
      )}
      {problem && <p role="alert" className="mt-4 alert">{problem}</p>}
    </div>
  );
}
