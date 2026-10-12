import { getBrick } from "./registry";
import { DEFAULT_LIMITS, type Block, type FieldValue, type Limits, type Workspace } from "./types";
import { validate } from "./validate";
import { createBlock, newId } from "./workspace";

/**
 * The compact program format used by templates and the AI Builder.
 * A spec may only reference bricks in the registry, and is validated before it becomes a workspace.
 */
export interface BlockSpec {
  type: string;
  fields?: Record<string, FieldValue>;
  inputs?: Record<string, BlockSpec>;
  slots?: Record<string, BlockSpec[]>;
}

export interface ProgramSpec {
  name?: string;
  stacks: BlockSpec[][];
}

export interface SpecIssue {
  path: string;
  message: string;
}

export type SpecResult =
  | { ok: true; name: string; workspace: Workspace }
  | { ok: false; issues: SpecIssue[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function specToWorkspace(
  spec: unknown,
  limits: Pick<Limits, "maxBlocks" | "maxDepth"> = DEFAULT_LIMITS,
  /** Override to get stable ids, e.g. for previews rendered on the server. */
  makeId: () => string = newId,
): SpecResult {
  const issues: SpecIssue[] = [];
  const blocks: Record<string, Block> = {};
  const paths = new Map<string, string>();
  let count = 0;

  const build = (raw: unknown, path: string): string | null => {
    if (!isRecord(raw) || typeof raw.type !== "string") {
      issues.push({ path, message: "Each brick needs a type." });
      return null;
    }
    const def = getBrick(raw.type);
    if (!def) {
      issues.push({ path, message: `Unknown brick type "${raw.type}".` });
      return null;
    }
    if (++count > limits.maxBlocks) {
      if (count === limits.maxBlocks + 1) issues.push({ path, message: `Program has more than ${limits.maxBlocks} bricks.` });
      return null;
    }
    for (const key of Object.keys(raw)) {
      if (!["type", "fields", "inputs", "slots"].includes(key)) issues.push({ path, message: `Unknown property "${key}".` });
    }

    const block = createBlock(raw.type, makeId());
    blocks[block.id] = block;
    paths.set(block.id, path);

    if (raw.fields !== undefined && !isRecord(raw.fields)) issues.push({ path, message: "fields must be an object." });
    for (const [name, value] of Object.entries(isRecord(raw.fields) ? raw.fields : {})) {
      if (!def.fields.some((f) => f.name === name)) {
        issues.push({ path, message: `"${def.type}" has no field "${name}".` });
      } else if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        issues.push({ path, message: `Field "${name}" must be text, a number or true/false.` });
      } else {
        block.fields[name] = value;
      }
    }

    if (raw.inputs !== undefined && !isRecord(raw.inputs)) issues.push({ path, message: "inputs must be an object." });
    for (const [name, child] of Object.entries(isRecord(raw.inputs) ? raw.inputs : {})) {
      if (!def.inputs.some((i) => i.name === name)) {
        issues.push({ path, message: `"${def.type}" has no input "${name}".` });
      } else {
        block.inputs[name] = build(child, `${path}.inputs.${name}`);
      }
    }

    if (raw.slots !== undefined && !isRecord(raw.slots)) issues.push({ path, message: "slots must be an object." });
    for (const [name, stack] of Object.entries(isRecord(raw.slots) ? raw.slots : {})) {
      if (!def.slots.includes(name)) {
        issues.push({ path, message: `"${def.type}" has no slot "${name}".` });
      } else {
        block.slots[name] = buildStack(stack, `${path}.slots.${name}`);
      }
    }
    return block.id;
  };

  const buildStack = (raw: unknown, path: string): string | null => {
    if (!Array.isArray(raw)) {
      issues.push({ path, message: "A stack must be a list of bricks." });
      return null;
    }
    const ids = raw.map((item, i) => build(item, `${path}[${i}]`)).filter((id): id is string => id !== null);
    ids.forEach((id, i) => {
      blocks[id].next = ids[i + 1] ?? null;
    });
    return ids[0] ?? null;
  };

  if (!isRecord(spec) || !Array.isArray(spec.stacks) || spec.stacks.length === 0) {
    return { ok: false, issues: [{ path: "stacks", message: "A program needs at least one stack." }] };
  }

  const roots = spec.stacks
    .map((stack, i) => buildStack(stack, `stacks[${i}]`))
    .filter((id): id is string => id !== null)
    .map((id, i) => ({ id, x: 40 + i * 380, y: 40 }));
  const workspace: Workspace = { blocks, roots };

  if (issues.length === 0) {
    // Generated programs are held to a stricter bar than hand-built ones: warnings are rejected too.
    for (const issue of validate(workspace, limits).issues) {
      issues.push({ path: issue.blockId ? (paths.get(issue.blockId) ?? "program") : "program", message: issue.message });
    }
  }
  if (issues.length > 0) return { ok: false, issues };

  const name = typeof spec.name === "string" && spec.name.trim() ? spec.name.trim().slice(0, 80) : "Untitled program";
  return { ok: true, name, workspace };
}
