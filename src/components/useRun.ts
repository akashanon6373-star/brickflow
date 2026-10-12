"use client";

import { useCallback, useRef, useState } from "react";
import { demoServices } from "@/engine/demo";
import { runProgram } from "@/engine/interpreter";
import { getBrick } from "@/engine/registry";
import type { ProgramEvent, Receipt, Workspace } from "@/engine/types";
import type { StatusMap } from "./Bricks";

const STEP_MS = 170;

/** A clearly fake wallet for simulated buy and sell events. */
export const SAMPLE_WALLET = "SampLeWa11etXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";

/** A simulated event that will trigger the first event brick of the program. */
export function sampleEvent(ws: Workspace): ProgramEvent {
  const first = ws.roots.map((root) => ws.blocks[root.id]).find((block) => block && getBrick(block.type)?.shape === "event");
  const f = first?.fields ?? {};
  const named = String(f.token ?? "ANY").replace(/^\$/, "").toUpperCase();
  const token = named === "" || named === "ANY" ? "BRIK" : named;
  switch (first?.type) {
    case "on_buy":
    case "on_sell":
      return {
        type: first.type === "on_buy" ? "buy" : "sell",
        token,
        amountUsd: Math.max(Math.round(Number(f.minUsd) * 1.2), 100),
        wallet: SAMPLE_WALLET,
        simulated: true,
      };
    case "on_volume": {
      const threshold = Number(f.threshold);
      return { type: "volume", token, previousVolume: Math.round(threshold * 0.82), volume: Math.round(threshold * 1.25), simulated: true };
    }
    case "on_holders": {
      const count = Number(f.count);
      return { type: "holders", token, previousHolders: count - 1, holders: count, simulated: true };
    }
    case "on_timer":
      return { type: "timer", simulated: true };
    case "on_webhook":
      return { type: "webhook", name: String(f.name), simulated: true };
    default:
      return { type: "manual", simulated: true };
  }
}

interface RunState {
  ws: Workspace | null;
  status: StatusMap;
  receipt: Receipt | null;
  running: boolean;
}

const IDLE: RunState = { ws: null, status: {}, receipt: null, running: false };

/**
 * Runs a program in the browser against demo services, then replays the receipt step by step
 * so each brick lights up in the order it ran.
 */
export function useRun(ws: Workspace) {
  const [state, setState] = useState<RunState>(IDLE);
  const generation = useRef(0);

  const run = useCallback(
    async (event: ProgramEvent) => {
      const mine = ++generation.current;
      setState({ ws, status: {}, receipt: null, running: true });
      const result = await runProgram(ws, event, { services: demoServices(), settings: { instantWaits: true } });
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const shown: StatusMap = {};
      for (const step of result.steps) {
        if (generation.current !== mine) return;
        shown[step.blockId] = step.status;
        if (!reduce) {
          const status: StatusMap = { ...shown, [step.blockId]: step.status === "executed" ? "active" : step.status };
          setState({ ws, status, receipt: null, running: true });
          await new Promise((resolve) => setTimeout(resolve, STEP_MS));
        }
      }
      if (generation.current !== mine) return;
      setState({ ws, status: shown, receipt: result, running: false });
    },
    [ws],
  );

  // Results belong to the program they came from: after the program changes, they are no longer shown.
  const { status, receipt, running } = state.ws === ws ? state : IDLE;
  return { status, receipt, running, run };
}
