import type { ReactNode } from "react";
import { getBrick } from "@/engine/registry";
import type { BrickDef, Block, Category, Workspace } from "@/engine/types";
import { BRICK_TEXT, LITERALS } from "./brickText";

export type BrickStatus = "executed" | "skipped" | "failed" | "active";
export type StatusMap = Record<string, BrickStatus | undefined>;

export const CATEGORY_CODE: Record<Category, string> = {
  event: "EV",
  logic: "LG",
  data: "DT",
  agent: "AG",
  crypto: "CR",
  action: "AC",
};

interface ViewProps {
  ws: Workspace;
  status?: StatusMap;
}

function template(def: BrickDef): string {
  return (
    BRICK_TEXT[def.type] ??
    [def.label, ...def.fields.map((f) => `{${f.name}}`), ...def.inputs.map((i) => `{${i.name}}`)].join(" ")
  );
}

/** The words, fields and sockets of one brick, in reading order. */
function Parts({ block, def, ws, status }: ViewProps & { block: Block; def: BrickDef }) {
  const parts: ReactNode[] = [];
  template(def)
    .split(/(\{\w+\})/)
    .forEach((piece, i) => {
      const name = piece.match(/^\{(\w+)\}$/)?.[1];
      if (!name) {
        if (piece.trim()) parts.push(<span key={i}>{piece.trim()}</span>);
      } else if (def.inputs.some((socket) => socket.name === name)) {
        const child = block.inputs[name] ? ws.blocks[block.inputs[name]!] : undefined;
        parts.push(child ? <Value key={i} block={child} ws={ws} status={status} /> : <span key={i} className="brick-empty" aria-label="empty" />);
      } else if (name in block.fields && String(block.fields[name]) !== "") {
        parts.push(
          <span key={i} className="brick-field">
            {String(block.fields[name])}
          </span>,
        );
      }
    });
  return <>{parts}</>;
}

function Value({ block, ws, status }: ViewProps & { block: Block }) {
  const def = getBrick(block.type);
  if (!def) return <span className="brick-field">?</span>;
  if (LITERALS.has(block.type)) {
    const value = String(Object.values(block.fields)[0] ?? "");
    return (
      <span className="brick-field" data-status={status?.[block.id]}>
        {value === "" ? "…" : value}
      </span>
    );
  }
  return (
    <span className="brick brick-value" data-cat={def.category} data-status={status?.[block.id]}>
      <Parts block={block} def={def} ws={ws} status={status} />
    </span>
  );
}

function Statement({ block, ws, status }: ViewProps & { block: Block }) {
  const def = getBrick(block.type);
  if (!def) return <div className="brick">Unknown brick “{block.type}”</div>;
  return (
    <div className="brick" data-cat={def.category} data-status={block.disabled ? "skipped" : status?.[block.id]}>
      <div className="brick-row">
        <span className="brick-code">{CATEGORY_CODE[def.category]}</span>
        <Parts block={block} def={def} ws={ws} status={status} />
      </div>
      {def.slots.map((slot) => (
        <div key={slot} className="brick-slot">
          {def.slots.length > 1 && <div className="brick-slot-name">{slot}</div>}
          <Stack ws={ws} first={block.slots[slot]} status={status} />
        </div>
      ))}
    </div>
  );
}

function Stack({ ws, first, status }: ViewProps & { first: string | null | undefined }) {
  const blocks: Block[] = [];
  const seen = new Set<string>();
  for (let id = first; id && ws.blocks[id] && !seen.has(id); id = ws.blocks[id].next) {
    seen.add(id);
    blocks.push(ws.blocks[id]);
  }
  if (blocks.length === 0) return <span className="brick-empty" aria-label="empty" />;
  return (
    <div className="brick-stack">
      {blocks.map((block) => (
        <Statement key={block.id} block={block} ws={ws} status={status} />
      ))}
    </div>
  );
}

/** A read-only picture of a whole program: every root stack, side by side when there is room. */
export function Program({ ws, status }: ViewProps) {
  if (ws.roots.length === 0) return <p className="text-sm font-bold text-muted">No bricks yet.</p>;
  return (
    <div className="flex flex-wrap items-start gap-6">
      {ws.roots.map((root) => (
        <Stack key={root.id} ws={ws} first={root.id} status={status} />
      ))}
    </div>
  );
}
