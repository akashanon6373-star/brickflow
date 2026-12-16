import type { Effect, Receipt } from "@/engine/types";

const OUTCOME: Record<Receipt["outcome"], { label: string; className: string }> = {
  success: { label: "Success", className: "tag-working" },
  failure: { label: "Failed", className: "tag-demo" },
  "no-match": { label: "No brick matched", className: "tag-off" },
  timeout: { label: "Timed out", className: "tag-demo" },
  stopped: { label: "Stopped", className: "tag-off" },
  invalid: { label: "Not valid", className: "tag-demo" },
};

function describe(effect: Effect): { kind: string; text: string } {
  switch (effect.kind) {
    case "feed":
      return { kind: "Feed", text: effect.text };
    case "alert":
      return { kind: `Alert · ${effect.level}`, text: effect.text };
    case "task":
      return { kind: "Task", text: effect.title };
    case "notify":
      return { kind: "Notify", text: effect.text };
    case "log":
      return { kind: "Log", text: effect.text };
    case "record":
      return { kind: `Record · ${effect.status}`, text: effect.note };
    case "webhook":
      return { kind: effect.simulated ? "Webhook · simulated" : "Webhook", text: effect.url };
    case "tx-preview":
      return { kind: "Preview only", text: `${effect.side} $${effect.usd} of ${effect.token} — nothing signed or sent` };
    case "trade-proposal":
      return { kind: "Trade approval queued", text: `${effect.side} $${effect.usd} of ${effect.token} on ${effect.chain} — wallet-signed execution is not available yet` };
    case "transfer-proposal":
      return { kind: "Needs approval", text: `${effect.sol} SOL to ${effect.to}${effect.memo ? ` — ${effect.memo}` : ""}` };
    case "agent":
      return { kind: "Agent", text: `${effect.name} (${effect.role})` };
    case "decision":
      return { kind: `Decision · ${effect.decision}`, text: `${effect.agent}: ${effect.reason}` };
  }
}

export function ReceiptView({ receipt }: { receipt: Receipt }) {
  const count = (status: string) => new Set(receipt.steps.filter((s) => s.status === status).map((s) => s.blockId)).size;
  const outcome = OUTCOME[receipt.outcome];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`tag ${outcome.className}`}>{outcome.label}</span>
        {receipt.trigger.simulated && <span className="tag">Simulated event</span>}
        {receipt.usedDemoData && <span className="tag tag-demo">Demo data</span>}
      </div>

      {receipt.error && <p className="text-sm font-bold text-[var(--bad)]">{receipt.error.message}</p>}

      {receipt.effects.length > 0 && (
        <ul className="space-y-2">
          {receipt.effects.map((effect, i) => {
            const { kind, text } = describe(effect);
            return (
              <li key={i} className="border border-rule bg-paper px-3 py-2">
                <p className="eyebrow">{kind}</p>
                <p className="text-sm font-bold [overflow-wrap:anywhere]">{text}</p>
              </li>
            );
          })}
        </ul>
      )}

      <dl className="mono grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.72rem] text-muted">
        <dt>run</dt>
        <dd>{receipt.runId}</dd>
        <dt>program</dt>
        <dd>
          v{receipt.programVersion} · {receipt.programHash.slice(0, 12)}…
        </dd>
        <dt>trigger</dt>
        <dd>{receipt.trigger.type}</dd>
        <dt>bricks</dt>
        <dd>
          {count("executed")} ran · {count("skipped")} skipped · {count("failed")} failed
        </dd>
      </dl>
    </div>
  );
}
