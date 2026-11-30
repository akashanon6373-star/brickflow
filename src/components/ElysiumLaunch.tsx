"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

declare global {
  interface Window {
    ethereum?: {
      request(args: { method: string; params?: unknown[] }): Promise<unknown>;
      on?: (event: string, callback: (accounts: string[]) => void) => void;
    };
  }
}

interface LaunchOptions {
  chainId: number;
  launchEnabled: boolean;
  launchFeeHype: string;
  configs: Array<{ id: number; feePercent: number; quote: string }>;
}

interface Prepared {
  transaction: { to: `0x${string}`; from: `0x${string}`; data: `0x${string}`; value: `0x${string}`; chainId: number };
  intent: string;
  expiresInSeconds: number;
  review: Record<string, string | number | boolean | null>;
  warnings: string[];
  estimatedNativeCost: string;
}

function isUnknownChain(cause: unknown) {
  return typeof cause === "object" && cause !== null && "code" in cause && cause.code === 4902;
}

export function ElysiumLaunch() {
  const [owner, setOwner] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [supply, setSupply] = useState("1000000000");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [twitter, setTwitter] = useState("");
  const [telegram, setTelegram] = useState("");
  const [logo, setLogo] = useState("");
  const [metadataURI, setMetadataURI] = useState("");
  const [selectedLogo, setSelectedLogo] = useState<File | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [options, setOptions] = useState<LaunchOptions | null>(null);
  const [configId, setConfigId] = useState("");
  const [loadProblem, setLoadProblem] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [txHash, setTxHash] = useState("");
  const [problem, setProblem] = useState("");
  const [success, setSuccess] = useState("");
  const [successUrl, setSuccessUrl] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const loadOptions = async () => {
      try {
        const response = await fetch("/api/elysium/configs");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load Montra launch options.");
        if (active) {
          setOptions(data);
          setConfigId(data.configs?.[0] ? String(data.configs[0].id) : "");
        }
      } catch (cause) {
        if (active) setLoadProblem(cause instanceof Error ? cause.message : "Could not load Montra launch options.");
      }
    };
    void loadOptions();
    return () => {
      active = false;
    };
  }, []);

  const invalidateMetadata = () => {
    setLogo("");
    setMetadataURI("");
    setPrepared((current) => txHash ? current : null);
  };

  const connect = useCallback(async () => {
    setProblem("");
    if (!window.ethereum) {
      setProblem("Install a browser EVM wallet such as MetaMask, then reconnect.");
      return;
    }
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      if (!Array.isArray(accounts) || typeof accounts[0] !== "string") {
        throw new Error("The wallet did not return an EVM address.");
      }
      setOwner(accounts[0]);
      setPrepared(null);
      setTxHash("");
      window.ethereum.on?.("accountsChanged", (nextAccounts) => {
        setOwner(nextAccounts[0] ?? "");
        setPrepared(null);
        setTxHash("");
      });
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Wallet connection was cancelled.");
    }
  }, []);

  const uploadMetadata = async () => {
    if (!selectedLogo) return;
    setProblem("");
    setLogoUploading(true);
    invalidateMetadata();
    try {
      const form = new FormData();
      form.set("logo", selectedLogo);
      form.set("name", name);
      form.set("symbol", symbol);
      form.set("description", description);
      form.set("website", website);
      form.set("twitter", twitter);
      form.set("telegram", telegram);
      const response = await fetch("/api/elysium/metadata", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not upload Montra metadata.");
      setLogo(data.logo);
      setMetadataURI(data.metadataURI);
      setSelectedLogo(null);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not upload Montra metadata.");
    } finally {
      setLogoUploading(false);
    }
  };

  const prepare = async (event: FormEvent) => {
    event.preventDefault();
    setProblem("");
    if (txHash && !successUrl) {
      setProblem("Check the pending Montra transaction before preparing another launch.");
      return;
    }
    setSuccess("");
    setSuccessUrl("");
    setTxHash("");
    setPrepared(null);
    if (!owner) {
      setProblem("Connect an EVM wallet first.");
      return;
    }
    if (!metadataURI || !logo) {
      setProblem("Upload your final logo and metadata to Montra before preparing the launch.");
      return;
    }
    if (!configId || !options?.launchEnabled) {
      setProblem("Montra has no enabled HYPE launch configuration right now.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/elysium/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          owner,
          name,
          symbol,
          supply,
          description,
          logo,
          metadataURI,
          website,
          twitter,
          telegram,
          configId: Number(configId),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not prepare the Montra launch.");
      setPrepared(data);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not prepare the Montra launch.");
    } finally {
      setBusy(false);
    }
  };

  const verifyLaunch = async (hash: string, intent: string) => {
    const response = await fetch("/api/elysium/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ txHash: hash, intent }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Could not verify the Montra launch.");
    if (data.verified) {
      setSuccess(`Launched on Montra: ${data.contractAddress}`);
      setSuccessUrl(data.launchUrl);
      setPrepared(null);
    } else {
      setSuccess("Transaction submitted. Montra has not confirmed it yet; check again shortly.");
    }
  };

  const signAndLaunch = async () => {
    if (!prepared || !window.ethereum) return;
    setProblem("");
    setSuccess("");
    setBusy(true);
    try {
      const chainIdHex = `0x${prepared.transaction.chainId.toString(16)}`;
      try {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
      } catch (cause) {
        if (!isUnknownChain(cause)) throw cause;
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: chainIdHex,
            chainName: "Elysium",
            nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
            rpcUrls: ["https://rpc.montramarkets.xyz"],
            blockExplorerUrls: ["https://montramarkets.xyz"],
          }],
        });
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
      }
      const submittedHash = await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [prepared.transaction],
      });
      if (typeof submittedHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(submittedHash)) {
        throw new Error("The wallet did not return a valid transaction hash.");
      }
      setTxHash(submittedHash);
      await verifyLaunch(submittedHash, prepared.intent);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "The Montra launch was not completed.");
    } finally {
      setBusy(false);
    }
  };

  const checkLaunch = async () => {
    if (!txHash || !prepared) return;
    setProblem("");
    setBusy(true);
    try {
      await verifyLaunch(txHash, prepared.intent);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not verify the Montra launch.");
    } finally {
      setBusy(false);
    }
  };

  const edit = (setter: (value: string) => void, value: string) => {
    setter(value);
    invalidateMetadata();
  };

  return (
    <div className="card p-5">
      <p className="eyebrow">Elysium launch · Montra</p>
      <h2 className="h2 mt-2 text-xl">Launch on Montra</h2>
      <p className="lede mt-3 text-sm">
        Montra creates the fixed-supply token and HYPE pool. Your wallet signs the reviewed transaction.
      </p>
      <button type="button" className="btn btn-sm mt-4" onClick={() => void connect()}>
        {owner ? `Connected ${owner.slice(0, 6)}…${owner.slice(-4)}` : "Connect EVM wallet"}
      </button>
      {loadProblem && <p role="alert" className="mt-4 alert">{loadProblem}</p>}
      {options && (
        <p className="mt-3 text-xs text-muted">
          {options.launchEnabled
            ? `Montra launch fee: ${options.launchFeeHype} HYPE. Launch fee tier depends on the selected row.`
            : "Montra has temporarily paused launches."}
        </p>
      )}
      <form className="mt-6 grid gap-4" onSubmit={(event) => void prepare(event)}>
        <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Coin name
            <input className="field mt-1 normal-case tracking-normal" placeholder="Example Coin" value={name} maxLength={32} onChange={(event) => edit(setName, event.target.value)} required />
          </label>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted">
              Token logo (max 2 MB)
              <input
                className="field mt-1 normal-case tracking-normal"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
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
            <button type="button" className="btn btn-sm mt-2" disabled={!selectedLogo || !name.trim() || !symbol || logoUploading} onClick={() => void uploadMetadata()}>
              {logoUploading ? "Uploading…" : metadataURI ? "Uploaded to Montra" : "Upload logo & metadata"}
            </button>
            {selectedLogo && <p className="mt-1 truncate text-xs text-muted">{selectedLogo.name}</p>}
          </div>
        </div>
        {(logo || logoUploading) && (
          <div className="flex items-center gap-3 rounded border border-rule p-3">
            {logo ? <img src={logo} alt="Uploaded token logo" className="h-16 w-16 rounded-full object-cover" /> : <div className="h-16 w-16 rounded-full border border-dashed border-rule" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{logoUploading ? "Uploading to Montra…" : "Logo and metadata uploaded"}</p>
              {metadataURI && <p className="mono mt-1 max-w-[240px] truncate text-xs text-muted">{metadataURI}</p>}
            </div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Symbol
            <input className="field mt-1 normal-case tracking-normal" placeholder="COIN" value={symbol} maxLength={10} onChange={(event) => edit(setSymbol, event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} required />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Whole-token supply (1B–1Q)
            <input className="field mt-1 normal-case tracking-normal" type="text" inputMode="numeric" placeholder="1000000000" value={supply} onChange={(event) => { setSupply(event.target.value); setPrepared((current) => txHash ? current : null); }} required />
          </label>
        </div>
        <label className="block text-xs font-bold uppercase tracking-wider text-muted">
          Montra HYPE launch configuration
          <select className="field mt-1 normal-case tracking-normal" value={configId} onChange={(event) => { setConfigId(event.target.value); setPrepared((current) => txHash ? current : null); }} required disabled={!options?.configs.length}>
            {options?.configs.map((config) => (
              <option key={config.id} value={config.id}>Row {config.id} · {config.feePercent}% fee · HYPE</option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold uppercase tracking-wider text-muted">
          Description
          <textarea className="field mt-1 min-h-24 normal-case tracking-normal" placeholder="Tell holders what this coin is for." value={description} maxLength={500} onChange={(event) => edit(setDescription, event.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Website
            <input className="field mt-1 normal-case tracking-normal" placeholder="https://" value={website} onChange={(event) => edit(setWebsite, event.target.value)} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            X / Twitter
            <input className="field mt-1 normal-case tracking-normal" placeholder="@handle" value={twitter} onChange={(event) => edit(setTwitter, event.target.value)} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Telegram
            <input className="field mt-1 normal-case tracking-normal" placeholder="t.me/community" value={telegram} onChange={(event) => edit(setTelegram, event.target.value)} />
          </label>
        </div>
        <p className="text-xs text-muted">Montra tokens use 18 decimals. The supply is fixed and added to the pool; the launch has no first buy.</p>
        <button type="submit" className="btn btn-primary" disabled={busy || !owner || !metadataURI || !configId || !options?.launchEnabled || Boolean(txHash && !successUrl)}>
          {busy ? "Working…" : "Prepare Montra launch"}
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
          <p className="mt-3 text-sm">Estimated cost: <strong>{prepared.estimatedNativeCost} HYPE</strong></p>
          <ul className="mt-3 list-disc pl-5 text-sm text-muted">
            {prepared.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
          <button type="button" className="btn btn-primary mt-4" disabled={busy} onClick={() => void signAndLaunch()}>
            {busy ? "Waiting for wallet…" : "Sign & launch on Montra"}
          </button>
        </div>
      )}
      {txHash && (
        <div className="mt-6 border border-rule p-4">
          <p className="eyebrow">Transaction submitted</p>
          <p className="mono mt-2 break-all text-xs">{txHash}</p>
          {prepared && <button type="button" className="btn btn-sm mt-4" disabled={busy} onClick={() => void checkLaunch()}>Check on-chain verification</button>}
        </div>
      )}
      {problem && <p role="alert" className="mt-4 alert">{problem}</p>}
      {success && <p role="status" className="mt-4 alert border-lime">{success}</p>}
      {successUrl && <a className="btn btn-sm mt-3" href={successUrl} target="_blank" rel="noreferrer">Open Montra token</a>}
    </div>
  );
}
