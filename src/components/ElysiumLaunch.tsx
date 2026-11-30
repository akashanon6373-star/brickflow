"use client";

import { useCallback, useState, type FormEvent } from "react";

declare global {
  interface Window {
    ethereum?: {
      request(args: { method: string; params?: unknown[] }): Promise<unknown>;
      on?: (event: string, callback: (accounts: string[]) => void) => void;
    };
  }
}

interface Prepared {
  transaction: { to: null; from: `0x${string}`; data: `0x${string}`; chainId: number };
  intent: string;
  expiresInSeconds: number;
  review: Record<string, string | number | boolean | null>;
  warnings: string[];
  estimatedNativeCost: string;
}

export function ElysiumLaunch() {
  const [owner, setOwner] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [decimals, setDecimals] = useState(18);
  const [supply, setSupply] = useState("");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [twitter, setTwitter] = useState("");
  const [telegram, setTelegram] = useState("");
  const [logo, setLogo] = useState("");
  const [logoUploading, setLogoUploading] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [problem, setProblem] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  const connect = useCallback(async () => {
    setProblem("");
    if (!window.ethereum) {
      setProblem("Install a browser EVM wallet such as MetaMask, then reconnect.");
      return;
    }
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" }) as string[];
    setOwner(accounts[0] ?? "");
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
    setSuccess("");
    setPrepared(null);
    if (!owner) {
      setProblem("Connect an EVM wallet first.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/elysium/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner, name, symbol, decimals, supply }),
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
    if (!prepared || !window.ethereum) return;
    setProblem("");
    setSuccess("");
    setBusy(true);
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: `0x${prepared.transaction.chainId.toString(16)}` }],
      });
      const txHash = await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [prepared.transaction],
      }) as string;
      const response = await fetch("/api/elysium/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ txHash, intent: prepared.intent }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not verify the deployment.");
      setSuccess(`Deployed and verified: ${data.contractAddress}`);
      setPrepared(null);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "The deployment was not completed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-5">
      <p className="eyebrow">Elysium launch</p>
      <h2 className="h2 mt-2 text-xl">Launch a fixed-supply ERC-20</h2>
      <p className="lede mt-3 text-sm">
        Create a fixed-supply ERC-20. Your wallet signs the transaction; BrickFlow never receives or stores private keys.
      </p>
      <button type="button" className="btn btn-sm mt-4" onClick={() => void connect()}>
        {owner ? `Connected ${owner.slice(0, 6)}…${owner.slice(-4)}` : "Connect EVM wallet"}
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
            <input className="field mt-1 normal-case tracking-normal" placeholder="COIN" value={symbol} onChange={(event) => setSymbol(event.target.value.toUpperCase())} required />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Decimals
            <input className="field mt-1 normal-case tracking-normal" type="number" min={0} max={18} value={decimals} onChange={(event) => setDecimals(Number(event.target.value))} required />
          </label>
        </div>
        <label className="block text-xs font-bold uppercase tracking-wider text-muted">
          Whole-token supply
          <input className="field mt-1 normal-case tracking-normal" type="text" inputMode="numeric" placeholder="1000000000" value={supply} onChange={(event) => setSupply(event.target.value)} required />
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
        <button type="submit" className="btn btn-primary" disabled={busy || !owner}>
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
          <p className="mt-3 text-sm">Estimated cost: <strong>{prepared.estimatedNativeCost} native coins</strong></p>
          <ul className="mt-3 list-disc pl-5 text-sm text-muted">
            {prepared.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
          <button type="button" className="btn btn-primary mt-4" disabled={busy} onClick={() => void signAndDeploy()}>
            {busy ? "Deploying…" : "Sign & deploy"}
          </button>
        </div>
      )}
      {problem && <p role="alert" className="mt-4 alert">{problem}</p>}
      {success && <p role="status" className="mt-4 alert border-lime">{success}</p>}
    </div>
  );
}
