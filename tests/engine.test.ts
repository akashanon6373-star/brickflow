import { describe, expect, it } from "vitest";
import { demoServices, memoryStore } from "@/engine/demo";
import { runProgram, type RunOptions } from "@/engine/interpreter";
import { createProject, exportProject, importProject } from "@/engine/project";
import { ALL_BRICKS } from "@/engine/registry";
import { specToWorkspace, type BlockSpec } from "@/engine/spec";
import { TEMPLATES } from "@/engine/templates";
import type { ProgramEvent, Workspace } from "@/engine/types";
import { validate } from "@/engine/validate";
import { addBlock, canConnect, connect, deleteBlock, duplicate, emptyWorkspace, extractBlock } from "@/engine/workspace";

const WALLET = "4Nd1mYQzvgV8Vr3Z3nYb7pD6T8K7k9xQ2f5uE1cR9aBc";

function build(stacks: BlockSpec[][]): Workspace {
  const result = specToWorkspace({ stacks });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.workspace;
}

function template(id: string): Workspace {
  const result = specToWorkspace(TEMPLATES.find((t) => t.id === id)!.spec);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.workspace;
}

const byType = (ws: Workspace, type: string) => Object.values(ws.blocks).filter((b) => b.type === type);
const text = (value: string): BlockSpec => ({ type: "text", fields: { value } });
const log = (value: string): BlockSpec => ({ type: "log", inputs: { message: text(value) } });

const volumeEvent: ProgramEvent = { type: "volume", token: "BRIK", previousVolume: 8200, volume: 12500, simulated: true };
const run = (ws: Workspace, event: ProgramEvent, extra: Partial<RunOptions> = {}) =>
  runProgram(ws, event, { services: demoServices(), ...extra });

describe("registry", () => {
  it("has 52 bricks in 6 categories with unique types", () => {
    expect(ALL_BRICKS).toHaveLength(52);
    expect(new Set(ALL_BRICKS.map((b) => b.type)).size).toBe(52);
    expect(new Set(ALL_BRICKS.map((b) => b.category)).size).toBe(6);
  });

  it("gives every value brick an output type and no other brick one", () => {
    for (const b of ALL_BRICKS) expect(b.output !== undefined).toBe(b.shape === "value");
  });
});

describe("workspace", () => {
  it("only snaps compatible bricks", () => {
    const event = addBlock(emptyWorkspace(), "on_manual", { x: 0, y: 0 });
    const iff = addBlock(event.ws, "if", { x: 0, y: 0 });
    const number = addBlock(iff.ws, "number", { x: 0, y: 0 });
    const flag = addBlock(number.ws, "program_enabled", { x: 0, y: 0 });
    const stop = addBlock(flag.ws, "stop", { x: 0, y: 0 });
    const ws = stop.ws;

    expect(canConnect(ws, { parentId: iff.id, kind: "input", name: "condition" }, number.id)).toMatch(/boolean/);
    expect(canConnect(ws, { parentId: iff.id, kind: "input", name: "condition" }, flag.id)).toBeNull();
    expect(canConnect(ws, { parentId: iff.id, kind: "next" }, event.id)).toMatch(/nothing above/);
    expect(canConnect(ws, { parentId: stop.id, kind: "next" }, iff.id)).toMatch(/below/);
    expect(canConnect(ws, { parentId: event.id, kind: "next" }, number.id)).toMatch(/sockets/);
  });

  it("never lets a stack attach inside itself", () => {
    const ws = build([[{ type: "on_manual" }, { type: "repeat", slots: { body: [{ type: "wait" }] } }]]);
    const [repeat] = byType(ws, "repeat");
    const [wait] = byType(ws, "wait");
    expect(canConnect(ws, { parentId: wait.id, kind: "next" }, repeat.id)).toMatch(/inside itself/);
    expect(() => connect(ws, { parentId: wait.id, kind: "next" }, repeat.id)).toThrow();
  });

  it("inserts into a stack, extracts a single brick and heals", () => {
    let ws = build([[{ type: "on_manual" }, { type: "wait" }, { type: "stop" }]]);
    const [event] = byType(ws, "on_manual");
    const [wait] = byType(ws, "wait");
    const [stop] = byType(ws, "stop");
    const added = addBlock(ws, "repeat", { x: 9, y: 9 });
    ws = connect(added.ws, { parentId: event.id, kind: "next" }, added.id);
    expect(ws.blocks[event.id].next).toBe(added.id);
    expect(ws.blocks[added.id].next).toBe(wait.id);
    expect(ws.roots).toHaveLength(1);

    ws = extractBlock(ws, wait.id, { x: 5, y: 5 });
    expect(ws.blocks[added.id].next).toBe(stop.id);
    expect(ws.blocks[wait.id].next).toBeNull();
    expect(ws.roots.map((r) => r.id)).toContain(wait.id);

    ws = deleteBlock(ws, added.id);
    expect(ws.blocks[stop.id]).toBeUndefined();
    expect(ws.blocks[event.id].next).toBeNull();
  });

  it("duplicates a brick with its sockets but not the stack below", () => {
    const ws = build([[{ type: "on_manual" }, log("hi"), { type: "stop" }]]);
    const [original] = byType(ws, "log");
    const copy = duplicate(ws, original.id, { x: 1, y: 1 });
    const clone = copy.ws.blocks[copy.id];
    expect(clone.next).toBeNull();
    expect(clone.inputs.message).not.toBe(original.inputs.message);
    expect(copy.ws.blocks[clone.inputs.message!].fields.value).toBe("hi");
    expect(Object.keys(copy.ws.blocks)).toHaveLength(6);
  });
});

describe("validation", () => {
  it("accepts every template", () => {
    expect(TEMPLATES).toHaveLength(7);
    for (const t of TEMPLATES) {
      const result = specToWorkspace(t.spec);
      expect(result.ok, `${t.id}: ${JSON.stringify(result)}`).toBe(true);
    }
  });

  it("reports missing values, loose bricks and type mismatches on the brick", () => {
    const event = addBlock(emptyWorkspace(), "on_manual", { x: 0, y: 0 });
    const iff = addBlock(event.ws, "if", { x: 0, y: 0 });
    const loose = addBlock(connect(iff.ws, { parentId: event.id, kind: "next" }, iff.id), "wait", { x: 0, y: 0 });
    const result = validate(loose.ws);
    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(expect.objectContaining({ blockId: iff.id, code: "missing-value" }));
    expect(result.issues).toContainEqual(expect.objectContaining({ blockId: loose.id, code: "loose", severity: "warning" }));

    const number = addBlock(loose.ws, "number", { x: 0, y: 0 });
    const forced: Workspace = {
      blocks: { ...number.ws.blocks, [iff.id]: { ...number.ws.blocks[iff.id], inputs: { condition: number.id } } },
      roots: number.ws.roots.filter((r) => r.id !== number.id),
    };
    expect(validate(forced).issues).toContainEqual(expect.objectContaining({ blockId: number.id, code: "type-mismatch" }));
  });

  it("reports cycles, shared connections and oversized programs", () => {
    const ws = build([[{ type: "on_manual" }, { type: "wait" }, { type: "wait" }]]);
    const [first, second] = byType(ws, "wait");
    const cyclic: Workspace = { ...ws, blocks: { ...ws.blocks, [second.id]: { ...second, next: first.id } } };
    const codes = validate(cyclic).issues.map((i) => i.code);
    expect(codes).toContain("cycle");
    expect(codes).toContain("shared");
    expect(validate(ws, { maxBlocks: 2, maxDepth: 12 }).issues.map((i) => i.code)).toContain("too-large");
  });

  it("rejects specs with unknown bricks, fields, options and loose stacks", () => {
    const bad = specToWorkspace({
      stacks: [[{ type: "on_manual" }, { type: "drain_wallet" }, { type: "wait", fields: { minutes: 1 } }]],
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      const messages = bad.issues.map((i) => i.message).join("\n");
      expect(messages).toMatch(/drain_wallet/);
      expect(messages).toMatch(/no field "minutes"/);
    }
    const option = specToWorkspace({
      stacks: [[{ type: "on_manual" }, { type: "alert", fields: { level: "apocalyptic" }, inputs: { message: text("x") } }]],
    });
    expect(option.ok).toBe(false);
    expect(specToWorkspace({ stacks: [[{ type: "wait" }]] }).ok).toBe(false);
    expect(specToWorkspace({ stacks: [] }).ok).toBe(false);
  });
});

describe("interpreter", () => {
  it("runs the volume template end to end and returns a full receipt", async () => {
    const ws = template("volume-spike-feed");
    const receipt = await run(ws, volumeEvent, { programVersion: 4 });
    expect(receipt.outcome).toBe("success");
    expect(receipt.programVersion).toBe(4);
    expect(receipt.programHash).toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.effects).toContainEqual(expect.objectContaining({ kind: "feed", text: "🚀 $BRIK volume just crossed 12500!" }));
    expect(receipt.effects).toContainEqual(
      expect.objectContaining({ kind: "record", status: "success", note: "volume alert posted for BRIK" }),
    );
    expect(receipt.steps.every((s) => s.status === "executed")).toBe(true);
    expect((await run(ws, volumeEvent)).programHash).toBe(receipt.programHash);
  });

  it("returns no-match when the threshold is not crossed", async () => {
    const ws = template("volume-spike-feed");
    expect((await run(ws, { type: "volume", token: "BRIK", previousVolume: 11000, volume: 12500 })).outcome).toBe("no-match");
    expect((await run(ws, { type: "buy", token: "BRIK", amountUsd: 50 })).outcome).toBe("no-match");
  });

  it("branches and marks the untaken branch as skipped", async () => {
    const ws = template("whale-buy-watch");
    const small = await run(ws, { type: "buy", token: "BRIK", amountUsd: 6000, wallet: WALLET });
    expect(small.effects.filter((e) => e.kind === "alert")).toEqual([expect.objectContaining({ level: "warning" })]);
    expect(small.steps.filter((s) => s.status === "skipped").map((s) => s.type)).toEqual(["alert", "create_task"]);

    const whale = await run(ws, { type: "buy", token: "BRIK", amountUsd: 25000, wallet: WALLET });
    expect(whale.effects).toContainEqual(expect.objectContaining({ kind: "alert", level: "critical" }));
    expect(whale.effects).toContainEqual(
      expect.objectContaining({ kind: "task", title: `Check wallet ${WALLET} after whale buy` }),
    );
  });

  it("stops the stack on an error and attributes it to the brick", async () => {
    const ws = build([
      [{ type: "on_manual" }, { type: "log", inputs: { message: { type: "get_var", fields: { name: "nope" } } } }, log("never")],
    ]);
    const receipt = await run(ws, { type: "manual" });
    const [getVar] = byType(ws, "get_var");
    expect(receipt.outcome).toBe("failure");
    expect(receipt.error).toEqual({ blockId: getVar.id, message: 'Variable "nope" has not been set.' });
    expect(receipt.effects).toHaveLength(0);
    expect(receipt.steps.at(-1)).toMatchObject({ type: "log", status: "skipped" });
  });

  it("enforces the step budget, the timeout and cancellation", async () => {
    const increment: BlockSpec = {
      type: "change_var",
      fields: { name: "n" },
      inputs: { by: { type: "number", fields: { value: 1 } } },
    };
    const loop = build([
      [
        { type: "on_manual" },
        {
          type: "repeat",
          fields: { times: 100 },
          slots: { body: [{ type: "repeat", fields: { times: 100 }, slots: { body: [increment] } }] },
        },
      ],
    ]);
    const budget = await run(loop, { type: "manual" });
    expect(budget.outcome).toBe("failure");
    expect(budget.error?.message).toMatch(/2000 steps/);

    const slow = build([[{ type: "on_manual" }, { type: "wait", fields: { seconds: 10 } }]]);
    expect((await run(slow, { type: "manual" }, { limits: { timeoutMs: 30 } })).outcome).toBe("timeout");

    const controller = new AbortController();
    const pending = run(slow, { type: "manual" }, { signal: controller.signal });
    controller.abort();
    expect((await pending).outcome).toBe("stopped");

    expect((await run(slow, { type: "manual" }, { settings: { instantWaits: true } })).outcome).toBe("success");
  });

  it("returns invalid without running anything when validation fails", async () => {
    const event = addBlock(emptyWorkspace(), "on_manual", { x: 0, y: 0 });
    const empty = addBlock(event.ws, "log", { x: 0, y: 0 });
    const ws = connect(empty.ws, { parentId: event.id, kind: "next" }, empty.id);
    const receipt = await run(ws, { type: "manual" });
    expect(receipt.outcome).toBe("invalid");
    expect(receipt.steps).toHaveLength(0);
  });

  it("runs an agent with memory and labels demo data", async () => {
    const memory = memoryStore();
    const receipt = await runProgram(
      template("holders-community-agent"),
      { type: "holders", token: "BRIK", previousHolders: 99, holders: 100 },
      { services: demoServices({ memory }) },
    );
    expect(receipt.outcome).toBe("success");
    expect(memory.data["Herald:last_milestone"]).toBe("100 holders on BRIK");
    expect(receipt.effects).toContainEqual(expect.objectContaining({ kind: "decision", agent: "Herald", decision: "ACT" }));
    expect(receipt.usedDemoData).toBe(true);
    expect(receipt.effects.find((e) => e.kind === "feed")).toMatchObject({ text: expect.stringContaining("[DEMO AI]") });
  });

  it("never creates a transfer proposal above the limit or to a bad address", async () => {
    const ws = template("buyer-reward-proposal");
    const buy: ProgramEvent = { type: "buy", token: "BRIK", amountUsd: 15000, wallet: WALLET };
    const ok = await run(ws, buy);
    expect(ok.effects).toContainEqual(
      expect.objectContaining({ kind: "transfer-proposal", to: WALLET, sol: 0.01, memo: "Thanks for the 15000 buy" }),
    );

    const over = await run(ws, buy, { settings: { transferLimitSol: 0.005 } });
    expect(over.outcome).toBe("failure");
    expect(over.effects.some((e) => e.kind === "transfer-proposal")).toBe(false);

    const noWallet = await run(ws, { type: "buy", token: "BRIK", amountUsd: 15000 });
    expect(noWallet.outcome).toBe("failure");
    expect(noWallet.effects.some((e) => e.kind === "transfer-proposal")).toBe(false);
  });

  it("refuses demo market data when only live data is allowed", async () => {
    const ws = template("guarded-buy-preview");
    const buy: ProgramEvent = { type: "buy", token: "STUD", amountUsd: 2000 };
    const demo = await run(ws, buy);
    expect(demo.effects).toContainEqual(expect.objectContaining({ kind: "tx-preview", side: "buy", token: "STUD", usd: 25 }));
    const cloud = await run(ws, buy, { settings: { liveDataOnly: true } });
    expect(cloud.outcome).toBe("failure");
    expect(cloud.error?.message).toMatch(/never act on demo data/);
    expect(cloud.effects).toHaveLength(0);
  });

  it("creates a wallet-reviewed trade proposal only for live cloud executions", async () => {
    const ws = build([[
      { type: "on_buy", fields: { minUsd: 1, token: "ANY" } },
      { type: "prepare_buy", fields: { token: "ANY" }, inputs: { usd: { type: "number", fields: { value: 25 } } } },
    ]]);
    const event: ProgramEvent = {
      type: "buy",
      token: "So11111111111111111111111111111111111111112",
      amountUsd: 100,
      sourceId: "pump-signature:0",
    };

    const live = await run(ws, event, { settings: { liveDataOnly: true } });
    expect(live.effects).toContainEqual(expect.objectContaining({
      kind: "trade-proposal",
      chain: "solana",
      side: "buy",
      token: event.token,
      usd: 25,
      sourceId: event.sourceId,
    }));

    const missingAddress = await run(ws, { ...event, token: "BRIK" }, { settings: { liveDataOnly: true } });
    expect(missingAddress.outcome).toBe("failure");
    expect(missingAddress.effects).toHaveLength(0);
  });

  it("only fires the targeted event brick when the event names one", async () => {
    const ws = build([
      [{ type: "on_timer" }, log("a")],
      [{ type: "on_timer" }, log("b")],
    ]);
    expect((await run(ws, { type: "timer" })).effects).toHaveLength(2);
    const targeted = await run(ws, { type: "timer", blockId: ws.roots[1].id });
    expect(targeted.effects).toEqual([expect.objectContaining({ text: "b" })]);
  });
});

describe("projects", () => {
  it("round-trips through JSON and always gets a new id", () => {
    const project = createProject("Mine", template("whale-buy-watch"));
    const imported = importProject(exportProject(project));
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.project.id).not.toBe(project.id);
      expect(imported.project.workspace).toEqual(project.workspace);
    }
  });

  it("rejects files that are not BrickFlow projects or reference unknown bricks", () => {
    expect(importProject("nope").ok).toBe(false);
    expect(importProject("{}").ok).toBe(false);
    const file = JSON.parse(exportProject(createProject("Mine", template("whale-buy-watch"))));
    const firstId = Object.keys(file.project.workspace.blocks)[0];
    file.project.workspace.blocks[firstId].type = "steal_keys";
    expect(importProject(JSON.stringify(file)).ok).toBe(false);
  });
});
