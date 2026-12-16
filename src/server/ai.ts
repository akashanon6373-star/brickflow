import Anthropic from "@anthropic-ai/sdk";
import { demoAi } from "@/engine/demo";
import { ALL_BRICKS } from "@/engine/registry";
import { specToWorkspace, type ProgramSpec, type SpecIssue } from "@/engine/spec";
import { TEMPLATES } from "@/engine/templates";
import type { Services } from "@/engine/types";
import { env } from "./http";

/**
 * Provider order, one used per request: Groq (free tier) when GROQ_API_KEY is set,
 * otherwise Anthropic when ANTHROPIC_API_KEY is set, otherwise the labelled demo planner.
 */
export type AiProvider = "groq" | "anthropic" | "demo";

const CLAUDE_MODEL = "claude-opus-5-5";
// A refused request is re-run on Anthropic's recommended fallback model instead of failing.
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
/** Groq's free-tier default; override per deployment with GROQ_MODEL. */
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

export function aiProvider(): AiProvider {
  if (env("GROQ_API_KEY") !== undefined) return "groq";
  if (env("ANTHROPIC_API_KEY") !== undefined) return "anthropic";
  return "demo";
}

export function aiLive(): boolean {
  return aiProvider() !== "demo";
}

let client: Anthropic | undefined;
const anthropic = () => (client ??= new Anthropic());

/** Text-only chat messages; both providers accept this shape, and the repair loop stays simple. */
interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Groq's OpenAI-compatible chat completions endpoint; only the model is free-tuned. */
async function askGroq(system: string, messages: ChatMessage[], maxTokens: number): Promise<string> {
  const model = env("GROQ_MODEL") ?? DEFAULT_GROQ_MODEL;
  const response = await fetch(GROQ_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env("GROQ_API_KEY")!}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: maxTokens,
      messages: [{ role: "system", content: system }, ...messages],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Groq returned HTTP ${response.status}. ${detail.slice(0, 300)}`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
  };
  const choice = data.choices?.[0];
  if (choice?.finish_reason === "length") throw new Error("The AI reply was cut off before it finished.");
  const text = choice?.message?.content ?? "";
  if (!text.trim()) throw new Error("The AI returned an empty reply.");
  return text;
}

/** Claude via the Anthropic SDK (kept for deployments that configure it over Groq). */
async function askClaude(system: string, messages: ChatMessage[], maxTokens: number): Promise<string> {
  const response = await anthropic().beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    output_config: { effort: "low" },
    system,
    messages,
  });
  if (response.stop_reason === "refusal") throw new Error("The AI declined this request.");
  if (response.stop_reason === "max_tokens") throw new Error("The AI reply was cut off before it finished.");
  return response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
}

/** Free models cap their context/output lower; one round of repair instead of two. */
const MAX_TOKENS = { groq: 8192, anthropic: 16_000 } as const;
const REPAIR_ROUNDS = { groq: 3, anthropic: 2 } as const;

async function ask(provider: "groq" | "anthropic", system: string, messages: ChatMessage[], maxTokens: number): Promise<string> {
  return provider === "groq" ? askGroq(system, messages, maxTokens) : askClaude(system, messages, maxTokens);
}

const TEXT_SYSTEM =
  "You write short posts and summaries for a crypto community tool. Reply with the text only, at most three sentences. " +
  "Only use numbers that appear in the request; never invent prices, volumes, liquidity, holder counts or confirmations. " +
  "Never give financial, investment or legal advice.";

/** AI-4: without any API key a clearly labelled demo writer is used and no model is called. */
export const aiText: Services["ai"] = {
  async text(prompt) {
    const provider = aiProvider();
    if (provider === "demo") return demoAi.text(prompt);
    return { text: (await ask(provider, TEXT_SYSTEM, [{ role: "user", content: prompt }], 1024)).trim(), demo: false };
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

The product never signs or sends trades by itself: in live deployments, prepare_buy and prepare_sell create pending trade approvals. Wallet-signed trade execution is not available yet, so never claim a trade can be completed from the approval queue. Test runs only show previews. Live trade actions require a real token contract or mint address; use a specific address rather than ANY. propose_transfer only creates a proposal that a person must sign. If the request asks for unattended trading or transfers, build the closest program that uses those approval-gated bricks instead.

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
 * gets automatic repair rounds, and is validated again in the browser before it is rendered.
 */
export async function buildProgram(prompt: string): Promise<BuildResult> {
  const provider = aiProvider();
  if (provider === "demo") {
    const spec = demoPlan(prompt);
    const result = specToWorkspace(spec);
    return result.ok
      ? { ok: true, mode: "demo", spec, name: result.name, repaired: false }
      : { ok: false, mode: "demo", issues: result.issues };
  }

  const messages: ChatMessage[] = [{ role: "user", content: prompt }];
  let issues: SpecIssue[] = [];
  for (let attempt = 0; attempt < REPAIR_ROUNDS[provider]; attempt++) {
    const reply = await ask(provider, BUILD_SYSTEM, messages, MAX_TOKENS[provider]);
    const spec = parseSpec(reply);
    const result = spec ? specToWorkspace(spec) : { ok: false as const, issues: [{ path: "program", message: "The reply was not valid JSON." }] };
    if (result.ok) return { ok: true, mode: "ai", spec: spec as ProgramSpec, name: result.name, repaired: attempt > 0 };
    issues = result.issues;
    messages.push(
      { role: "assistant", content: reply },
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
