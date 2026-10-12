import type { Workspace } from "./types";
import { validate } from "./validate";
import { newId } from "./workspace";

export const PROJECT_FORMAT = "brickflow.project";
export const PROJECT_VERSION = 1;

export interface Project {
  id: string;
  name: string;
  /** Bumped on every saved change; recorded on each execution receipt. */
  version: number;
  createdAt: number;
  updatedAt: number;
  workspace: Workspace;
}

export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  formatVersion: number;
  project: Project;
}

export function createProject(name: string, workspace: Workspace, now = Date.now()): Project {
  return { id: newId(), name, version: 1, createdAt: now, updatedAt: now, workspace };
}

export function exportProject(project: Project): string {
  const file: ProjectFile = { format: PROJECT_FORMAT, formatVersion: PROJECT_VERSION, project };
  return JSON.stringify(file, null, 2);
}

export type ImportResult = { ok: true; project: Project } | { ok: false; error: string };

/** DA-1: imports are checked and always get a new id, so they can never overwrite an existing project. */
export function importProject(json: string, now = Date.now()): ImportResult {
  let file: unknown;
  try {
    file = JSON.parse(json);
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }
  if (typeof file !== "object" || file === null) return { ok: false, error: "This is not a BrickFlow project file." };
  const { format, formatVersion, project } = file as Partial<ProjectFile>;
  if (format !== PROJECT_FORMAT) return { ok: false, error: "This is not a BrickFlow project file." };
  if (formatVersion !== PROJECT_VERSION) {
    return { ok: false, error: `This file uses format version ${String(formatVersion)}; this app reads version ${PROJECT_VERSION}.` };
  }
  const ws = project?.workspace;
  if (!project || typeof ws !== "object" || ws === null || typeof ws.blocks !== "object" || !Array.isArray(ws.roots)) {
    return { ok: false, error: "The project in this file has no workspace." };
  }

  const blocks = Object.values(ws.blocks ?? {});
  const wellFormed =
    blocks.every(
      (b) =>
        b &&
        typeof b.id === "string" &&
        ws.blocks[b.id] === b &&
        typeof b.type === "string" &&
        typeof b.fields === "object" &&
        typeof b.inputs === "object" &&
        typeof b.slots === "object" &&
        b.fields !== null &&
        b.inputs !== null &&
        b.slots !== null,
    ) &&
    ws.roots.every((r) => r && typeof r.id === "string" && Number.isFinite(r.x) && Number.isFinite(r.y));
  if (!wellFormed) return { ok: false, error: "The workspace in this file is damaged." };

  // Structural problems (unknown bricks, cycles, shared connections) are rejected; fixable ones are kept for the editor.
  const structural = new Set(["unknown-type", "cycle", "shared", "missing-brick", "unreachable", "too-large", "too-deep"]);
  const broken = validate(ws).issues.find((issue) => structural.has(issue.code));
  if (broken) return { ok: false, error: `The project cannot be opened: ${broken.message}` };

  const name = typeof project.name === "string" && project.name.trim() ? project.name.trim().slice(0, 80) : "Imported project";
  return { ok: true, project: { id: newId(), name, version: 1, createdAt: now, updatedAt: now, workspace: ws } };
}
