"use client";

import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createProject, exportProject } from "@/engine/project";
import { specToWorkspace, type SpecIssue } from "@/engine/spec";
import { TEMPLATES } from "@/engine/templates";
import type { EventType, ProgramEvent, Workspace } from "@/engine/types";
import { validate } from "@/engine/validate";
import { Program } from "./Bricks";
import { EXAMPLE_PROMPTS } from "./PromptBox";
import { ReceiptView } from "./ReceiptView";
import { SAMPLE_WALLET, sampleEvent, useRun } from "./useRun";
import { supabaseBrowserClient } from "@/lib/supabase-browser";

interface Loaded {
  name: string;
  workspace: Workspace;
  source: "template" | "ai" | "demo";
  repaired?: boolean;
}

function fromTemplate(id: string | null): Loaded {
  const template = TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
  const result = specToWorkspace(template.spec);
  return { name: template.name, workspace: result.ok ? result.workspace : { blocks: {}, roots: [] }, source: "template" };
}

const EVENT_TYPES: { type: EventType; label: string }[] = [
  { type: "buy", label: "Buy" },
  { type: "sell", label: "Sell" },
  { type: "volume", label: "Volume" },
  { type: "holders", label: "Holders" },
  { type: "timer", label: "Timer" },
  { type: "webhook", label: "Webhook" },
  { type: "manual", label: "Button" },
];

/** Fills in sensible values when the person switches to a different kind of event. */
function blankEvent(type: EventType): ProgramEvent {
  switch (type) {
    case "buy":
    case "sell":
      return { type, token: "BRIK", amountUsd: 6000, wallet: SAMPLE_WALLET, simulated: true };
    case "volume":
      return { type, token: "BRIK", previousVolume: 8200, volume: 12500, simulated: true };
    case "holders":
      return { type, token: "BRIK", previousHolders: 99, holders: 100, simulated: true };
    case "webhook":
      return { type, name: "announce", simulated: true };
    default:
      return { type, simulated: true };
  }
}

function NumberField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (value: number) => void }) {
  return (
    <label className="block text-xs font-bold uppercase tracking-wider text-muted">
      {label}
      <input
        type="number"
        min={0}
        className="field mt-1 normal-case tracking-normal"
        value={value ?? 0}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function TextField({ label, value, onChange }: { label: string; value: string | undefined; onChange: (value: string) => void }) {
  return (
    <label className="block text-xs font-bold uppercase tracking-wider text-muted">
      {label}
      <input className="field mt-1 normal-case tracking-normal" value={value ?? ""} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function Builder() {
  const router = useRouter();
  const params = useSearchParams();
  const templateId = params.get("template");
  const initialPrompt = params.get("prompt") ?? "";

  const [loaded, setLoaded] = useState<Loaded>(() => fromTemplate(templateId));
  const [prompt, setPrompt] = useState(initialPrompt);
  const [building, setBuilding] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [deploymentMessage, setDeploymentMessage] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [rejected, setRejected] = useState<SpecIssue[]>([]);
  const [event, setEvent] = useState<ProgramEvent>(() => sampleEvent(loaded.workspace));

  const { workspace } = loaded;
  const { status, receipt, running, run } = useRun(workspace);
  const issues = useMemo(() => validate(workspace).issues, [workspace]);

  const load = useCallback((next: Loaded) => {
    setLoaded(next);
    setEvent(sampleEvent(next.workspace));
    setProblem(null);
    setRejected([]);
  }, []);

  const build = useCallback(
    async (text: string) => {
      if (!text.trim() || building) return;
      setBuilding(true);
      setProblem(null);
      setRejected([]);
      try {
        const response = await fetch("/api/ai/build", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: text.trim() }),
        });
        const data = await response.json();
        if (!data.ok) {
          setProblem(data.error ?? "The builder could not make a valid program from that. Try rewording it.");
          setRejected(data.issues ?? []);
          return;
        }
        // The server already validated this spec; it is validated again here before anything is shown.
        const result = specToWorkspace(data.spec);
        if (!result.ok) {
          setProblem("The program from the server did not pass validation in the browser, so it was not loaded.");
          setRejected(result.issues);
          return;
        }
        load({ name: result.name, workspace: result.workspace, source: data.mode === "ai" ? "ai" : "demo", repaired: data.repaired });
      } catch {
        setProblem("Could not reach the builder. Check your connection and try again.");
      } finally {
        setBuilding(false);
      }
    },
    [building, load],
  );

  // A prompt handed over from the home page is built once, on arrival.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initialPrompt) return;
    started.current = true;
    void build(initialPrompt);
  }, [initialPrompt, build]);

  const download = () => {
    const blob = new Blob([exportProject(createProject(loaded.name, workspace))], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${loaded.name.replace(/[^\w-]+/g, "-").toLowerCase() || "program"}.brickflow.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const patch = (changes: Partial<ProgramEvent>) => setEvent((current) => ({ ...current, ...changes }));
  const errors = issues.filter((issue) => issue.severity === "error");
  const deploy = async () => {
    if (deploying || errors.length > 0) return;
    const client = supabaseBrowserClient();
    if (!client) {
      setProblem("Cloud deployment needs Supabase sign-in configuration.");
      return;
    }
    setDeploying(true);
    setProblem(null);
    setDeploymentMessage("");
    try {
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        setProblem("Sign in before deploying a cloud program.");
        router.push("/approvals");
        return;
      }
      const { data, error } = await client
        .from("deployments")
        .insert({ name: loaded.name, workspace, transfer_limit_sol: 0.05, preview_limit_usd: 100 })
        .select("id")
        .single();
      if (error) throw error;
      setDeploymentMessage(`Deployed for scheduled runs. ID: ${data.id}`);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not deploy the cloud program.");
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="wrap py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Builder</p>
          <h1 className="h2 mt-1">Say it, see it, test it.</h1>
        </div>
        <label className="text-xs font-bold uppercase tracking-wider text-muted">
          Start from a template
          <select
            className="field mt-1 normal-case tracking-normal"
            value={loaded.source === "template" ? (TEMPLATES.find((t) => t.name === loaded.name)?.id ?? "") : ""}
            onChange={(e) => {
              if (!e.target.value) return;
              load(fromTemplate(e.target.value));
              router.replace(`/build?template=${e.target.value}`, { scroll: false });
            }}
          >
            <option value="">Choose…</option>
            {TEMPLATES.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <form
        className="card mt-6 overflow-hidden"
        onSubmit={(e) => {
          e.preventDefault();
          void build(prompt);
        }}
      >
        <label htmlFor="build-prompt" className="flex flex-col gap-x-2 gap-y-0.5 border-b border-rule bg-cream px-4 py-2 text-sm font-bold sm:flex-row sm:items-center">
          Ask the builder
          <span className="font-semibold text-muted">Describe the program in one sentence.</span>
        </label>
        <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-end">
          <textarea
            id="build-prompt"
            rows={2}
            maxLength={1000}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={EXAMPLE_PROMPTS[2]}
            className="min-h-[3.2rem] flex-1 resize-none bg-transparent px-1 text-[1.05rem] font-semibold outline-none placeholder:text-[#5f6b8f]"
          />
          <button type="submit" className="btn btn-primary" disabled={building || !prompt.trim()}>
            {building ? "Building…" : "Build it →"}
          </button>
        </div>
      </form>

      {problem && (
        <div role="alert" className="mt-4 alert">
          <p className="font-bold">{problem}</p>
          {rejected.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm font-medium">
              {rejected.slice(0, 6).map((issue, i) => (
                <li key={i}>{issue.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="card min-w-0 overflow-hidden" aria-label="Program">
          <div className="flex flex-wrap items-center gap-2 border-b border-rule px-4 py-3">
            <h2 className="mr-auto text-lg font-bold tracking-normal">{loaded.name}</h2>
            {loaded.source === "demo" && <span className="tag tag-demo">Demo planner · no AI model used</span>}
            {loaded.source === "ai" && <span className="tag tag-working">{loaded.repaired ? "Built by AI · repaired once" : "Built by AI"}</span>}
            {loaded.source === "template" && <span className="tag">Template</span>}
            <span className={`tag ${errors.length ? "tag-demo" : "tag-working"}`}>{errors.length ? `${errors.length} to fix` : "Valid"}</span>
            <button type="button" className="btn btn-sm" onClick={download}>
              Export JSON
            </button>
            <button type="button" className="btn btn-primary btn-sm" disabled={deploying || errors.length > 0} onClick={() => void deploy()}>
              {deploying ? "Deploying…" : "Deploy 24/7"}
            </button>
          </div>
          <div className="dots min-h-72 overflow-x-auto p-5">
            <Program ws={workspace} status={status} />
          </div>
          {deploymentMessage && (
            <p role="status" className="mt-4 alert">
              {deploymentMessage} · <Link href="/approvals" className="underline">Review approvals</Link>
            </p>
          )}
          {issues.length > 0 && (
            <ul className="border-t border-rule bg-cream px-5 py-3 text-sm font-bold">
              {issues.map((issue, i) => (
                <li key={i}>
                  {issue.severity === "error" ? "✕" : "!"} {issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section id="test" className="card card-cream min-w-0 scroll-mt-40 p-5" aria-label="Test run">
          <h2 className="text-lg font-bold tracking-normal">Test run</h2>
          <p className="mt-1 text-sm font-medium text-muted">Fires a simulated event at your program. Nothing leaves this browser.</p>

          <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Event type">
            {EVENT_TYPES.map((option) => (
              <button
                key={option.type}
                type="button"
                aria-pressed={event.type === option.type}
                className={`btn btn-sm ${event.type === option.type ? "btn-primary" : ""}`}
                onClick={() => setEvent(blankEvent(option.type))}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            {"token" in event && <TextField label="Token" value={event.token} onChange={(token) => patch({ token })} />}
            {(event.type === "buy" || event.type === "sell") && (
              <NumberField label="Amount (USD)" value={event.amountUsd} onChange={(amountUsd) => patch({ amountUsd })} />
            )}
            {event.type === "volume" && (
              <>
                <NumberField label="Volume before" value={event.previousVolume} onChange={(previousVolume) => patch({ previousVolume })} />
                <NumberField label="Volume now" value={event.volume} onChange={(volume) => patch({ volume })} />
              </>
            )}
            {event.type === "holders" && (
              <>
                <NumberField label="Holders before" value={event.previousHolders} onChange={(previousHolders) => patch({ previousHolders })} />
                <NumberField label="Holders now" value={event.holders} onChange={(holders) => patch({ holders })} />
              </>
            )}
            {event.type === "webhook" && <TextField label="Webhook name" value={event.name} onChange={(name) => patch({ name })} />}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={running} onClick={() => void run(event)}>
              {running ? "Running…" : "Run test →"}
            </button>
            <button type="button" className="btn" onClick={() => setEvent(sampleEvent(workspace))}>
              Match my program
            </button>
          </div>

          <div className="mt-5 border-t border-rule pt-4" aria-live="polite">
            {receipt ? (
              <ReceiptView receipt={receipt} />
            ) : (
              <p className="text-sm font-bold text-muted">Run a test to get an execution receipt.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
