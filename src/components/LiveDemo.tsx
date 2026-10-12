"use client";

import { useEffect, useMemo, useRef } from "react";
import { TEMPLATES } from "@/engine/templates";
import { Program } from "./Bricks";
import { previewWorkspace } from "./brickText";
import { ReceiptView } from "./ReceiptView";
import { sampleEvent, useRun } from "./useRun";

/** The real interpreter running the volume template against a simulated event, right on the home page. */
export function LiveDemo() {
  const ws = useMemo(() => previewWorkspace(TEMPLATES[0].spec), []);
  const event = useMemo(() => sampleEvent(ws), [ws]);
  const { status, receipt, running, run } = useRun(ws);
  const box = useRef<HTMLDivElement>(null);

  // Start the first run when the demo scrolls into view.
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void run(event);
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [run, event]);

  return (
    <div ref={box} className="card grid overflow-hidden md:grid-cols-[1.25fr_1fr]">
      <div className="dots min-w-0 p-5">
        <p className="eyebrow mb-3">
          Live interpreter · simulated volume {event.previousVolume?.toLocaleString("en-US")} → {event.volume?.toLocaleString("en-US")}
        </p>
        <Program ws={ws} status={status} />
      </div>
      <div className="min-w-0 border-t-[2.4px] border-ink bg-cream p-5 md:border-l-[2.4px] md:border-t-0">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="font-extrabold">Execution receipt</p>
          <button type="button" className="btn btn-sm" onClick={() => void run(event)} disabled={running}>
            {running ? "Running…" : "Run again"}
          </button>
        </div>
        {receipt ? <ReceiptView receipt={receipt} /> : <p className="text-sm font-bold text-muted">Watch each brick light up as it runs.</p>}
      </div>
    </div>
  );
}
