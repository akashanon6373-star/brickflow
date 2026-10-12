"use client";

import { useCallback, useEffect, useState } from "react";
import type { Integration } from "@/server/status";

const STATE = {
  working: { label: "Working", className: "tag-working" },
  demo: { label: "Demo", className: "tag-demo" },
  "not-configured": { label: "Not configured", className: "tag-off" },
} as const;

async function fetchStatus(): Promise<Integration[] | null> {
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    return response.ok ? (await response.json()).integrations : null;
  } catch {
    return null;
  }
}

/** DA-4: shows the live state of every integration, straight from the server. */
export function Integrations() {
  const [items, setItems] = useState<Integration[] | null>(null);
  const [failed, setFailed] = useState(false);

  const show = useCallback((result: Integration[] | null) => {
    setFailed(result === null);
    if (result) setItems(result);
  }, []);

  const load = useCallback(() => fetchStatus().then(show), [show]);

  useEffect(() => {
    let live = true;
    void fetchStatus().then((result) => live && show(result));
    return () => {
      live = false;
    };
  }, [show]);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold tracking-tight">Integrations</h2>
        <button type="button" className="btn btn-sm" onClick={() => void load()}>
          Recheck
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-4 rounded-[11px] border-[2.4px] border-ink bg-[#ffd9d9] p-4 font-bold">
          Could not load the integration status. Try again.
        </p>
      )}
      {!items && !failed && <p className="mt-4 font-bold text-muted">Checking…</p>}
      <ul className="mt-5 grid gap-4 md:grid-cols-2">
        {items?.map((item) => (
          <li key={item.id} className="card min-w-0 p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-extrabold">{item.name}</h3>
              <span className={`tag shrink-0 ${STATE[item.state].className}`}>{STATE[item.state].label}</span>
            </div>
            <p className="mt-2 text-sm font-medium text-muted">{item.detail}</p>
            {item.settings.length > 0 && <p className="mono mt-3 text-[0.68rem] text-muted [overflow-wrap:anywhere]">{item.settings.join(" · ")}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
