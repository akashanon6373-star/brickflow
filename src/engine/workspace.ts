import { getBrick, typesCompatible } from "./registry";
import type { Block, FieldValue, Workspace } from "./types";

export interface Point {
  x: number;
  y: number;
}

/** Where a brick can be attached: below a brick, in a value socket, or at the top of a statement slot. */
export type Target =
  | { parentId: string; kind: "next" }
  | { parentId: string; kind: "input"; name: string }
  | { parentId: string; kind: "slot"; name: string };

export function emptyWorkspace(): Workspace {
  return { blocks: {}, roots: [] };
}

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export function createBlock(type: string, id: string = newId()): Block {
  const def = getBrick(type);
  if (!def) throw new Error(`Unknown brick type "${type}"`);
  return {
    id,
    type,
    fields: Object.fromEntries(def.fields.map((f) => [f.name, f.default])),
    inputs: Object.fromEntries(def.inputs.map((i) => [i.name, null])),
    slots: Object.fromEntries(def.slots.map((s) => [s, null])),
    next: null,
  };
}

function withBlock(ws: Workspace, block: Block): Workspace {
  return { ...ws, blocks: { ...ws.blocks, [block.id]: block } };
}

function readTarget(block: Block, target: Target): string | null {
  if (target.kind === "next") return block.next;
  if (target.kind === "input") return block.inputs[target.name] ?? null;
  return block.slots[target.name] ?? null;
}

function writeTarget(block: Block, target: Target, childId: string | null): Block {
  if (target.kind === "next") return { ...block, next: childId };
  if (target.kind === "input") return { ...block, inputs: { ...block.inputs, [target.name]: childId } };
  return { ...block, slots: { ...block.slots, [target.name]: childId } };
}

export function addBlock(ws: Workspace, type: string, at: Point, id?: string): { ws: Workspace; id: string } {
  const block = createBlock(type, id);
  return {
    ws: { blocks: { ...ws.blocks, [block.id]: block }, roots: [...ws.roots, { id: block.id, ...at }] },
    id: block.id,
  };
}

/** Finds the connection that currently holds this brick, or null if it is a root. */
export function findParent(ws: Workspace, id: string): Target | null {
  for (const b of Object.values(ws.blocks)) {
    if (b.next === id) return { parentId: b.id, kind: "next" };
    for (const [name, child] of Object.entries(b.inputs)) {
      if (child === id) return { parentId: b.id, kind: "input", name };
    }
    for (const [name, child] of Object.entries(b.slots)) {
      if (child === id) return { parentId: b.id, kind: "slot", name };
    }
  }
  return null;
}

/** The brick, everything in its sockets and slots, and (optionally) everything below it. */
export function subtreeIds(ws: Workspace, id: string, includeNext = true): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (blockId: string | null, followNext: boolean) => {
    if (!blockId || seen.has(blockId)) return;
    const b = ws.blocks[blockId];
    if (!b) return;
    seen.add(blockId);
    out.push(blockId);
    for (const child of Object.values(b.inputs)) visit(child, true);
    for (const child of Object.values(b.slots)) visit(child, true);
    if (followNext) visit(b.next, true);
  };
  visit(id, includeNext);
  return out;
}

export function stackTail(ws: Workspace, id: string): Block {
  let b = ws.blocks[id];
  const seen = new Set<string>([id]);
  while (b.next && ws.blocks[b.next] && !seen.has(b.next)) {
    seen.add(b.next);
    b = ws.blocks[b.next];
  }
  return b;
}

/** Returns null when the connection is allowed, otherwise the reason it is not. */
export function canConnect(ws: Workspace, target: Target, childId: string): string | null {
  const parent = ws.blocks[target.parentId];
  const child = ws.blocks[childId];
  if (!parent || !child) return "Brick not found";
  const parentDef = getBrick(parent.type);
  const childDef = getBrick(child.type);
  if (!parentDef || !childDef) return "Unknown brick type";
  // ED-10: a stack can never be attached inside itself.
  if (subtreeIds(ws, childId).includes(target.parentId)) return "A stack cannot be attached inside itself";

  if (target.kind === "input") {
    const socket = parentDef.inputs.find((i) => i.name === target.name);
    if (!socket) return `"${parentDef.label}" has no socket "${target.name}"`;
    if (childDef.shape !== "value" || !childDef.output) return "Only value bricks fit in a socket";
    if (!typesCompatible(socket.type, childDef.output)) {
      return `This socket takes ${socket.type}, but "${childDef.label}" gives ${childDef.output}`;
    }
    return null;
  }

  if (childDef.shape === "value") return "Value bricks only fit in sockets";
  if (childDef.shape === "event") return "Event bricks have nothing above them";
  if (target.kind === "next") {
    if (parentDef.shape === "cap") return "Nothing can go below this brick";
    if (parentDef.shape === "value") return "Nothing can go below a value brick";
    return null;
  }
  if (!parentDef.slots.includes(target.name)) return `"${parentDef.label}" has no slot "${target.name}"`;
  return null;
}

/** Removes the brick from wherever it is attached (or from the roots) without placing it anywhere. */
function unlink(ws: Workspace, id: string): Workspace {
  const parent = findParent(ws, id);
  const roots = ws.roots.filter((r) => r.id !== id);
  if (!parent) return { ...ws, roots };
  return { blocks: { ...ws.blocks, [parent.parentId]: writeTarget(ws.blocks[parent.parentId], parent, null) }, roots };
}

/**
 * Attaches a brick (with everything below it) to a target. If the target is already occupied,
 * a displaced stack is re-attached below the incoming one when it fits, otherwise it becomes a loose root.
 */
export function connect(ws: Workspace, target: Target, childId: string, displacedAt: Point = { x: 0, y: 0 }): Workspace {
  const reason = canConnect(ws, target, childId);
  if (reason) throw new Error(reason);

  let out = unlink(ws, childId);
  const displaced = readTarget(out.blocks[target.parentId], target);
  out = withBlock(out, writeTarget(out.blocks[target.parentId], target, childId));
  if (!displaced || displaced === childId) return out;

  if (target.kind !== "input") {
    const tail = stackTail(out, childId);
    if (getBrick(tail.type)?.shape !== "cap") return withBlock(out, { ...tail, next: displaced });
  }
  return { ...out, roots: [...out.roots, { id: displaced, ...displacedAt }] };
}

/** Detaches a brick, and everything below it, into a new root stack. */
export function detach(ws: Workspace, id: string, at: Point): Workspace {
  if (!ws.blocks[id]) return ws;
  const out = unlink(ws, id);
  return { ...out, roots: [...out.roots, { id, ...at }] };
}

/** ED-4: pulls out a single brick and heals the stack by joining what was below it to what was above. */
export function extractBlock(ws: Workspace, id: string, at: Point): Workspace {
  const block = ws.blocks[id];
  if (!block) return ws;
  const parent = findParent(ws, id);
  const below = block.next;
  let out = withBlock(ws, { ...block, next: null });
  const rootIndex = out.roots.findIndex((r) => r.id === id);

  if (parent) {
    const heal = parent.kind === "input" ? null : below;
    out = withBlock(out, writeTarget(out.blocks[parent.parentId], parent, heal));
    return { ...out, roots: [...out.roots, { id, ...at }] };
  }

  // Extracting the top of a root stack: what was below becomes the root in its place.
  const roots = out.roots.filter((r) => r.id !== id);
  if (below) roots.push({ id: below, x: ws.roots[rootIndex]?.x ?? at.x, y: ws.roots[rootIndex]?.y ?? at.y });
  roots.push({ id, ...at });
  return { ...out, roots };
}

/** Deletes a brick with everything attached to it. With `single`, the stack below is kept and healed. */
export function deleteBlock(ws: Workspace, id: string, single = false): Workspace {
  if (!ws.blocks[id]) return ws;
  const base = single ? extractBlock(ws, id, { x: 0, y: 0 }) : unlink(ws, id);
  const doomed = new Set(subtreeIds(base, id, !single));
  const blocks = Object.fromEntries(Object.entries(base.blocks).filter(([key]) => !doomed.has(key)));
  return { blocks, roots: base.roots.filter((r) => !doomed.has(r.id)) };
}

/** Copies a brick with its sockets and slots (but not the stack below) into a new root. */
export function duplicate(ws: Workspace, id: string, at: Point): { ws: Workspace; id: string } {
  if (!ws.blocks[id]) throw new Error("Brick not found");
  const ids = subtreeIds(ws, id, false);
  const map = new Map(ids.map((old) => [old, newId()]));
  const remap = (ref: string | null) => (ref ? (map.get(ref) ?? null) : null);
  const blocks = { ...ws.blocks };
  for (const old of ids) {
    const b = ws.blocks[old];
    const copyId = map.get(old)!;
    blocks[copyId] = {
      ...b,
      id: copyId,
      fields: { ...b.fields },
      inputs: Object.fromEntries(Object.entries(b.inputs).map(([k, v]) => [k, remap(v)])),
      slots: Object.fromEntries(Object.entries(b.slots).map(([k, v]) => [k, remap(v)])),
      next: old === id ? null : remap(b.next),
    };
  }
  const copyId = map.get(id)!;
  return { ws: { blocks, roots: [...ws.roots, { id: copyId, ...at }] }, id: copyId };
}

export function setField(ws: Workspace, id: string, name: string, value: FieldValue): Workspace {
  const block = ws.blocks[id];
  if (!block) return ws;
  return withBlock(ws, { ...block, fields: { ...block.fields, [name]: value } });
}

export function setDisabled(ws: Workspace, id: string, disabled: boolean): Workspace {
  const block = ws.blocks[id];
  if (!block) return ws;
  return withBlock(ws, { ...block, disabled });
}

export function moveRoot(ws: Workspace, id: string, at: Point): Workspace {
  return { ...ws, roots: ws.roots.map((r) => (r.id === id ? { id, ...at } : r)) };
}
