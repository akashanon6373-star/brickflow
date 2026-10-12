import { getBrick, typesCompatible } from "./registry";
import { DEFAULT_LIMITS, type Block, type Issue, type Limits, type Workspace } from "./types";

export interface ValidationResult {
  /** True when there are no errors. Warnings (such as loose bricks) do not block a run. */
  valid: boolean;
  issues: Issue[];
}

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(value: unknown): value is string {
  return typeof value === "string" && SOLANA_ADDRESS.test(value);
}

export function validate(ws: Workspace, limits: Pick<Limits, "maxBlocks" | "maxDepth"> = DEFAULT_LIMITS): ValidationResult {
  const issues: Issue[] = [];
  const error = (blockId: string | null, code: string, message: string) =>
    issues.push({ blockId, code, severity: "error", message });
  const warning = (blockId: string | null, code: string, message: string) =>
    issues.push({ blockId, code, severity: "warning", message });

  const ids = Object.keys(ws.blocks);
  if (ids.length > limits.maxBlocks) {
    error(null, "too-large", `Program has ${ids.length} bricks; the limit is ${limits.maxBlocks}.`);
  }

  // Every brick may be held by at most one connection (or be a root).
  const holders = new Map<string, number>();
  const hold = (id: string | null, from: string | null) => {
    if (!id) return;
    if (!ws.blocks[id]) {
      error(from, "missing-brick", "This brick points at a brick that does not exist.");
      return;
    }
    holders.set(id, (holders.get(id) ?? 0) + 1);
  };
  for (const root of ws.roots) hold(root.id, null);
  for (const b of Object.values(ws.blocks)) {
    hold(b.next, b.id);
    for (const child of Object.values(b.inputs)) hold(child, b.id);
    for (const child of Object.values(b.slots)) hold(child, b.id);
  }
  for (const [id, count] of holders) {
    if (count > 1) error(id, "shared", "This brick is connected in more than one place.");
  }

  const visited = new Set<string>();
  const onPath = new Set<string>();

  const walk = (id: string | null, depth: number, position: "root" | "stack" | "value") => {
    if (!id) return;
    const block = ws.blocks[id];
    if (!block) return;
    if (onPath.has(id)) {
      error(id, "cycle", "This brick is part of a circular connection.");
      return;
    }
    if (visited.has(id)) return;
    visited.add(id);
    onPath.add(id);
    checkBlock(block, depth, position);
    onPath.delete(id);
  };

  const checkBlock = (block: Block, depth: number, position: "root" | "stack" | "value") => {
    const def = getBrick(block.type);
    if (!def) {
      error(block.id, "unknown-type", `Unknown brick type "${block.type}".`);
      return;
    }
    if (depth > limits.maxDepth) {
      error(block.id, "too-deep", `Bricks are nested more than ${limits.maxDepth} levels deep.`);
      return;
    }

    if (position === "value" && def.shape !== "value") {
      error(block.id, "misplaced", `"${def.label}" is not a value and cannot sit in a socket.`);
    }
    if (position !== "value" && def.shape === "value") {
      if (position === "root") warning(block.id, "loose", `"${def.label}" is loose and will not run.`);
      else error(block.id, "misplaced", `"${def.label}" is a value and cannot sit in a stack.`);
    }
    if (def.shape === "event" && position !== "root") {
      error(block.id, "misplaced", "Event bricks must start a stack.");
    }
    if (position === "root" && def.shape !== "event" && def.shape !== "value") {
      warning(block.id, "loose", "This stack has no event brick on top, so it will not run.");
    }
    if (block.next && (def.shape === "cap" || def.shape === "value")) {
      error(block.id, "misplaced", `Nothing can be attached below "${def.label}".`);
    }

    for (const key of Object.keys(block.fields)) {
      if (!def.fields.some((f) => f.name === key)) error(block.id, "unknown-field", `Unknown setting "${key}".`);
    }
    for (const field of def.fields) {
      const value = block.fields[field.name];
      if (value === undefined) {
        error(block.id, "missing-value", `"${def.label}" is missing "${field.name}".`);
      } else if (field.kind === "number") {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          error(block.id, "bad-value", `"${field.name}" must be a number.`);
        } else if (field.min !== undefined && value < field.min) {
          error(block.id, "bad-value", `"${field.name}" must be at least ${field.min}.`);
        } else if (field.max !== undefined && value > field.max) {
          error(block.id, "bad-value", `"${field.name}" must be at most ${field.max}.`);
        }
      } else if (field.kind === "select") {
        if (typeof value !== "string" || !field.options?.includes(value)) {
          error(block.id, "bad-option", `"${String(value)}" is not an option for "${field.name}".`);
        }
      } else if (field.kind === "boolean") {
        if (typeof value !== "boolean") error(block.id, "bad-value", `"${field.name}" must be true or false.`);
      } else if (typeof value !== "string") {
        error(block.id, "bad-value", `"${field.name}" must be text.`);
      } else if (!field.optional && value.trim() === "") {
        error(block.id, "missing-value", `"${def.label}" needs a value for "${field.name}".`);
      }
    }

    // The destination is a fixed address, or a single placeholder such as {wallet} that is checked when the brick runs.
    if (block.type === "propose_transfer" && !isSolanaAddress(block.fields.to) && !/^\{\w+\}$/.test(String(block.fields.to))) {
      error(block.id, "bad-value", "The destination must be a Solana wallet address or a placeholder such as {wallet}.");
    }
    if (block.type === "send_webhook" && !/^https:\/\/[^\s/]+/.test(String(block.fields.url ?? ""))) {
      error(block.id, "bad-value", "The webhook URL must start with https://.");
    }

    for (const key of Object.keys(block.inputs)) {
      if (!def.inputs.some((i) => i.name === key)) error(block.id, "unknown-input", `Unknown socket "${key}".`);
    }
    for (const socket of def.inputs) {
      const childId = block.inputs[socket.name];
      const child = childId ? ws.blocks[childId] : undefined;
      if (!child) {
        if (!socket.optional) error(block.id, "missing-value", `"${def.label}" has an empty "${socket.name}" socket.`);
        continue;
      }
      const childDef = getBrick(child.type);
      if (childDef?.output && !typesCompatible(socket.type, childDef.output)) {
        error(child.id, "type-mismatch", `"${socket.name}" takes ${socket.type}, but "${childDef.label}" gives ${childDef.output}.`);
      }
      walk(child.id, depth + 1, "value");
    }

    for (const key of Object.keys(block.slots)) {
      if (!def.slots.includes(key)) error(block.id, "unknown-slot", `Unknown slot "${key}".`);
    }
    for (const slot of def.slots) walk(block.slots[slot] ?? null, depth + 1, "stack");

    if (def.shape !== "value") walk(block.next, depth, "stack");
  };

  for (const root of ws.roots) walk(root.id, 0, "root");

  for (const id of ids) {
    if (!visited.has(id)) error(id, "unreachable", "This brick is not part of any stack.");
  }

  const hasEvent = ws.roots.some((r) => getBrick(ws.blocks[r.id]?.type ?? "")?.shape === "event");
  if (!hasEvent) warning(null, "no-event", "Add an event brick so the program has something to start it.");

  return { valid: !issues.some((i) => i.severity === "error"), issues };
}
