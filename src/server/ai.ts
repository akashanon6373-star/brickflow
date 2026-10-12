import Anthropic from "@anthropic-ai/sdk";
import { demoAi } from "@/engine/demo";
import { ALL_BRICKS } from "@/engine/registry";
import { specToWorkspace, type ProgramSpec, type SpecIssue } from "@/engine/spec";
import { TEMPLATES } from "@/engine/templates";
import type { Services } from "@/engine/types";
import { env } from "./http";

const MODEL = "claude-opus-5-5";
// A refused request is re-run on Anthropic's recommended fallback model instead of failing.
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function aiLive(): boolean {
  return env("ANTHROPIC_API_KEY") !== undefined;
}

let client: Anthropic | undefined;
const anthropic = () => (client ??= new Anthropic());

interface Reply {
  text: string;
  /** The full reply, passed back unchanged when the conversation continues. */
  content: Anthropic.Beta.BetaContentBlock[];
}

async function ask(system: string, messages: Anthropic.Beta.BetaMessageParam[], maxTokens: number): Promise<Reply> {
  const response = await anthropic().beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    output_config: { effort: "low" },
    system,
    messages,
  });
  if (response.stop_reason === "refusal") throw new Error("The AI declined this request.");
  if (response.stop_reason === "max_tokens") throw new Error("The AI reply was cut off before it finished.");
  const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  return { text, content: response.content };
}

const TEXT_SYSTEM =
  "You write short posts and summaries for a crypto community tool. Reply with the text only, at most three sentences. " +
  "Only use numbers that appear in the request; never invent prices, volumes, liquidity, holder counts or confirmations. " +
  "Never give financial, investment or legal advice.";

/** AI-4: without an API key a clearly labelled demo writer is used and no model is called. */
export const aiText: Services["ai"] = {
  async text(prompt) {
    if (!aiLive()) return demoAi.text(prompt);
    return { text: (await ask(TEXT_SYSTEM, [{ role: "user", content: prompt }], 1024)).text.trim(), demo: false };
  },
};

function brickCatalogue(): string {
  return ALL_BRICKS.map((b) => {
    const fields = b.fields.map((f) => `${f.name}:${f.kind === "select" ? f.options!.map((o) => JSON.stringify(o)).join("|") : f.kind}`);
    const inputs = b.inputs.map((i) => `${i.name}:${i.type}`);
    const parts = [
      `${b.type} [${b.shape}${b.output ? `→${b.output}` : ""}]`,
      fields.length ? `fields{${fields.join(", ")}}` : "",
      inputs.length ? `inputs{${inputs.join(", ")}}` : "",
      b.slots.length ? `slots{${b.slots.join(", ")}}` : "",
      `— ${b.description}`,
    ];
    return parts.filter(Boolean).join(" ");
  }).join("\n");
}

const BUILD_SYSTEM = `You turn a plain-English request into a BrickFlow program: a visual, block-based automation for Solana tokens.

Reply with a single JSON object and nothing else, in this shape:
{"name": string, "stacks": [[Brick, ...], ...]}
Brick = {"type": string, "fields"?: {name: value}, "inputs"?: {name: Brick}, "slots"?: {name: [Brick, ...]}}

Rules the validator enforces:
- Use only the brick types, fields, inputs and slots listed below. Anything else is rejected.
- Every stack starts with exactly one event brick, and event bricks appear nowhere else.
- "statement" bricks go in stacks and slots. "value" bricks go only in inputs, and their output type must match the input type ("any" matches everything). A "cap" brick must be last in its stack.
- Fill every input. Use "message" for text with {placeholders} such as {token}, {amount}, {wallet}, {volume}, {holders} or a variable name; use "text" for fixed text and "number" for numbers.
- An agent must be created with agent_create before other agent bricks use its name.
- Token fields take a symbol, or "ANY" to mean the token of the triggering event.

The product never trades or moves money by itself: prepare_buy and prepare_sell only record a preview, and propose_transfer only creates a proposal that a person must sign. If the request asks for automatic trading or transfers, build the closest program that uses those bricks instead.

Bricks:
${brickCatalogue()}

Example:
${JSON.stringify(TEMPLATES[2].spec)}`;

function parseSpec(reply: string): unknown {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
}

function amountIn(prompt: string, fallback: number): number {
  const match = prompt.match(/\$?\s*(\d[\d,]*(?:\.\d+)?)\s*([km])?\b/i);
  if (!match) return fallback;
  const base = Number(match[1].replace(/,/g, ""));
  const scale = match[2]?.toLowerCase() === "k" ? 1_000 : match[2]?.toLowerCase() === "m" ? 1_000_000 : 1;
  return Number.isFinite(base) ? base * scale : fallback;
}

/** The demo planner: keyword rules that pick and adjust a template. No model is involved. */
export function demoPlan(prompt: string): ProgramSpec {
  const text = prompt.toLowerCase();
  const pick = (id: string) => structuredClone(TEMPLATES.find((t) => t.id === id)!.spec);
  const setFirst = (spec: ProgramSpec, field: string, value: number) => {
    spec.stacks[0][0].fields = { ...spec.stacks[0][0].fields, [field]: value };
    return spec;
  };
  if (/holder/.test(text)) return setFirst(pick("holders-community-agent"), "count", Math.max(1, Math.round(amountIn(prompt, 100))));
  if (/volume/.test(text)) return setFirst(pick("volume-spike-feed"), "threshold", amountIn(prompt, 10_000));
  if (/webhook|discord|slack/.test(text)) return pick("webhook-relay");
  if (/every|daily|hour|schedule|digest|timer/.test(text)) return pick("daily-digest");
  if (/buy|whale|purchase/.test(text)) return setFirst(pick("whale-buy-watch"), "minUsd", amountIn(prompt, 5000));
  return {
    name: "Manual announcement",
    stacks: [
      [
        { type: "on_manual", fields: { label: "Run" } },
        { type: "post_feed", inputs: { message: { type: "text", fields: { value: prompt.trim().slice(0, 200) } } } },
        { type: "record_result", fields: { status: "success" }, inputs: { note: { type: "text", fields: { value: "posted" } } } },
      ],
    ],
  };
}

export type BuildResult =
  | { ok: true; mode: "demo" | "ai"; spec: ProgramSpec; name: string; repaired: boolean }
  | { ok: false; mode: "demo" | "ai"; issues: SpecIssue[] };

/**
 * AI-1..AI-3: the model may only output a spec referencing registered bricks. The spec is validated here,
 * gets one automatic repair round, and is validated again in the browser before it is rendered.
 */
export async function buildProgram(prompt: string): Promise<BuildResult> {
  if (!aiLive()) {
    const spec = demoPlan(prompt);
    const result = specToWorkspace(spec);
    return result.ok
      ? { ok: true, mode: "demo", spec, name: result.name, repaired: false }
      : { ok: false, mode: "demo", issues: result.issues };
  }

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  let issues: SpecIssue[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await ask(BUILD_SYSTEM, messages, 16000);
    const spec = parseSpec(reply.text);
    const result = spec ? specToWorkspace(spec) : { ok: false as const, issues: [{ path: "program", message: "The reply was not valid JSON." }] };
    if (result.ok) return { ok: true, mode: "ai", spec: spec as ProgramSpec, name: result.name, repaired: attempt > 0 };
    issues = result.issues;
    messages.push(
      { role: "assistant", content: reply.content },
      {
        role: "user",
        content: `The validator rejected that program. Fix every problem and reply with the corrected JSON object only.\n${issues
          .slice(0, 30)
          .map((issue) => `- ${issue.path}: ${issue.message}`)
          .join("\n")}`,
      },
    );
  }
  return { ok: false, mode: "ai", issues };
}
