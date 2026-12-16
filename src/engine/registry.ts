import type { BrickDef, Category, FieldDef, InputDef, Shape, ValueType } from "./types";

const text = (name: string, def = "", optional = false): FieldDef => ({ name, kind: "text", default: def, optional });
const num = (name: string, def: number, min?: number, max?: number): FieldDef => ({
  name,
  kind: "number",
  default: def,
  min,
  max,
});
const select = (name: string, options: readonly string[]): FieldDef => ({
  name,
  kind: "select",
  default: options[0],
  options,
});
const input = (name: string, type: ValueType, optional = false): InputDef => ({ name, type, optional });

interface BrickInit {
  fields?: FieldDef[];
  inputs?: InputDef[];
  slots?: string[];
  output?: ValueType;
}

function brick(
  category: Category,
  shape: Shape,
  type: string,
  label: string,
  description: string,
  init: BrickInit = {},
): BrickDef {
  return {
    type,
    category,
    shape,
    label,
    description,
    fields: init.fields ?? [],
    inputs: init.inputs ?? [],
    slots: init.slots ?? [],
    output: init.output,
  };
}

export const COMPARE_OPS = [">", "<", "=", "≠", "≥", "≤"] as const;
export const MATH_OPS = ["+", "-", "×", "÷", "%"] as const;
export const EVENT_FIELDS = ["amount", "price", "wallet", "side", "token", "volume", "holders"] as const;
export const AGENT_ROLES = ["community manager", "market analyst", "moderator", "assistant"] as const;
export const AGENT_MOODS = ["friendly", "professional", "hype", "analytical", "calm"] as const;
export const AGENT_SUBJECTS = ["the event", "a community update", "its memory"] as const;
export const DECISIONS = ["ACT", "HOLD", "ESCALATE"] as const;
export const ALERT_LEVELS = ["info", "warning", "critical"] as const;
export const RECORD_STATUSES = ["success", "skipped", "failed"] as const;

/** Token fields accept a symbol, or ANY to use the token of the triggering event. */
const token = () => text("token", "ANY");

const BRICKS: BrickDef[] = [
  // Events
  brick("event", "event", "on_buy", "when a buy ≥ $ hits", "Cloud polling runs about every 5 minutes. Use a Solana mint or Elysium contract; the first poll only baselines recent history.", {
    fields: [num("minUsd", 0, 0), token()],
  }),
  brick("event", "event", "on_sell", "when a sell ≥ $ hits", "Cloud polling runs about every 5 minutes. Use a Solana mint or Elysium contract; the first poll only baselines recent history.", {
    fields: [num("minUsd", 0, 0), token()],
  }),
  brick("event", "event", "on_volume", "when volume crosses $", "Starts when volume moves from below to at or above the threshold.", {
    fields: [token(), num("threshold", 10_000, 0)],
  }),
  brick("event", "event", "on_holders", "when reaches holders", "Starts when the holder count reaches the milestone.", {
    fields: [token(), num("count", 100, 1)],
  }),
  brick("event", "event", "on_timer", "every seconds", "Starts on a schedule. Cloud agents run at most once a minute.", {
    fields: [num("seconds", 300, 1)],
  }),
  brick("event", "event", "on_webhook", "when webhook is received", "Starts when a signed inbound webhook with this name arrives.", {
    fields: [text("name", "hook")],
  }),
  brick("event", "event", "on_manual", "when button is pressed", "Starts when a person presses the trigger button.", {
    fields: [text("label", "Run", true)],
  }),

  // Logic
  brick("logic", "statement", "if", "if", "Runs the bricks inside only when the condition is true.", {
    inputs: [input("condition", "boolean")],
    slots: ["then"],
  }),
  brick("logic", "statement", "if_else", "if / else", "Runs one branch when the condition is true and the other when it is false.", {
    inputs: [input("condition", "boolean")],
    slots: ["then", "else"],
  }),
  brick("logic", "statement", "repeat", "repeat times", "Repeats the bricks inside, up to 100 times.", {
    fields: [num("times", 3, 1, 100)],
    slots: ["body"],
  }),
  brick("logic", "statement", "wait", "wait seconds", "Pauses for up to 10 seconds.", {
    fields: [num("seconds", 1, 0, 10)],
  }),
  brick("logic", "cap", "stop", "stop", "Ends this stack here."),
  brick("logic", "value", "compare", "compare", "Compares two values.", {
    fields: [select("op", COMPARE_OPS)],
    inputs: [input("a", "any"), input("b", "any")],
    output: "boolean",
  }),
  brick("logic", "value", "logic_and", "and", "True when both sides are true.", {
    inputs: [input("a", "boolean"), input("b", "boolean")],
    output: "boolean",
  }),
  brick("logic", "value", "logic_or", "or", "True when either side is true.", {
    inputs: [input("a", "boolean"), input("b", "boolean")],
    output: "boolean",
  }),
  brick("logic", "value", "logic_not", "not", "Flips true and false.", {
    inputs: [input("value", "boolean")],
    output: "boolean",
  }),
  brick("logic", "value", "math", "math", "Adds, subtracts, multiplies, divides or takes a remainder.", {
    fields: [select("op", MATH_OPS)],
    inputs: [input("a", "number"), input("b", "number")],
    output: "number",
  }),
  brick("logic", "value", "number", "number", "A number.", {
    fields: [num("value", 0)],
    output: "number",
  }),
  brick("logic", "value", "boolean", "true / false", "True or false.", {
    fields: [select("value", ["true", "false"])],
    output: "boolean",
  }),

  // Data
  brick("data", "value", "text", "text", "A piece of text, used exactly as written.", {
    fields: [text("value", "", true)],
    output: "string",
  }),
  brick("data", "value", "message", "message", "Text with {placeholders} filled in from the event and your variables.", {
    fields: [text("template", "{token} update")],
    output: "string",
  }),
  brick("data", "statement", "set_var", "set to", "Stores a value in a variable.", {
    fields: [text("name", "msg")],
    inputs: [input("value", "any")],
  }),
  brick("data", "value", "get_var", "var", "Reads a variable.", {
    fields: [text("name", "msg")],
    output: "any",
  }),
  brick("data", "statement", "change_var", "change by", "Adds a number to a variable.", {
    fields: [text("name", "count")],
    inputs: [input("by", "number")],
  }),
  brick("data", "value", "event_field", "trade", "Reads a detail of the event that started this stack.", {
    fields: [select("field", EVENT_FIELDS)],
    output: "any",
  }),
  brick("data", "value", "program_enabled", "program is enabled", "True while this program is enabled.", {
    output: "boolean",
  }),
  brick("data", "value", "join_text", "join", "Joins two pieces of text.", {
    inputs: [input("a", "any"), input("b", "any")],
    output: "string",
  }),
  brick("data", "value", "timestamp", "current time", "The current time in milliseconds.", {
    output: "number",
  }),

  // Agents
  brick("agent", "statement", "agent_create", "create agent as", "Creates a named agent with a role.", {
    fields: [text("name", "Herald"), select("role", AGENT_ROLES)],
  }),
  brick("agent", "statement", "agent_personality", "feels", "Sets how an agent sounds.", {
    fields: [text("name", "Herald"), select("mood", AGENT_MOODS)],
  }),
  brick("agent", "statement", "agent_instructions", "follows", "Gives an agent standing instructions.", {
    fields: [text("name", "Herald"), text("instructions", "Never give financial advice.")],
  }),
  brick("agent", "value", "agent_summarize", "summarizes", "The agent writes a short summary.", {
    fields: [text("name", "Herald"), select("subject", AGENT_SUBJECTS)],
    output: "string",
  }),
  brick("agent", "value", "agent_ask", "answers", "The agent answers a question in its own voice.", {
    fields: [text("name", "Herald")],
    inputs: [input("question", "string")],
    output: "string",
  }),
  brick("agent", "statement", "agent_remember", "remembers", "Saves a fact to the agent's memory.", {
    fields: [text("name", "Herald"), text("key", "last_milestone")],
    inputs: [input("value", "any")],
  }),
  brick("agent", "value", "agent_recall", "recalls", "Reads a fact from the agent's memory.", {
    fields: [text("name", "Herald"), text("key", "last_milestone")],
    output: "any",
  }),
  brick("agent", "statement", "agent_decide", "decides because", "Records an agent decision and its reason.", {
    fields: [text("name", "Herald"), select("decision", DECISIONS)],
    inputs: [input("reason", "string")],
  }),

  // Crypto
  brick("crypto", "value", "token_price", "price of", "The token's current price in USD.", {
    fields: [token()],
    output: "number",
  }),
  brick("crypto", "value", "token_volume", "24h volume of", "The token's 24 hour volume in USD.", {
    fields: [token()],
    output: "number",
  }),
  brick("crypto", "value", "token_holders", "holders of", "The token's holder count.", {
    fields: [token()],
    output: "number",
  }),
  brick("crypto", "value", "token_liquidity", "liquidity of", "The token's liquidity in USD.", {
    fields: [token()],
    output: "number",
  }),
  brick("crypto", "value", "token_market_cap", "market cap of", "The token's market cap in USD.", {
    fields: [token()],
    output: "number",
  }),
  brick("crypto", "statement", "prepare_buy", "prepare buy $ of", "In a live deployment, queues a buy approval for the token address. Wallet-signed execution is not available yet.", {
    fields: [token()],
    inputs: [input("usd", "number")],
  }),
  brick("crypto", "statement", "prepare_sell", "prepare sell $ of", "In a live deployment, queues a sell approval for the token address. Wallet-signed execution is not available yet.", {
    fields: [token()],
    inputs: [input("usd", "number")],
  }),
  brick("crypto", "statement", "propose_transfer", "propose SOL transfer to", "Proposes a SOL transfer. A person must approve and sign it in their wallet.", {
    fields: [text("to", ""), text("memo", "", true)],
    inputs: [input("sol", "number")],
  }),

  // Actions
  brick("action", "statement", "post_feed", "post to feed", "Posts a message to the activity feed.", {
    inputs: [input("message", "string")],
  }),
  brick("action", "statement", "alert", "prepare alert", "Raises an alert at the chosen level.", {
    fields: [select("level", ALERT_LEVELS)],
    inputs: [input("message", "string")],
  }),
  brick("action", "statement", "create_task", "create task", "Creates a follow-up task for a person.", {
    inputs: [input("title", "string")],
  }),
  brick("action", "statement", "send_webhook", "send webhook to", "Sends a message to a URL. Simulated unless webhooks are switched on.", {
    fields: [text("url", "https://")],
    inputs: [input("body", "string")],
  }),
  brick("action", "statement", "notify", "notify me", "Sends you a notification.", {
    inputs: [input("message", "string")],
  }),
  brick("action", "statement", "log", "log", "Writes a line to the run log.", {
    inputs: [input("message", "any")],
  }),
  brick("action", "statement", "record_result", "record", "Records the result of this run.", {
    fields: [select("status", RECORD_STATUSES)],
    inputs: [input("note", "string")],
  }),
  brick("action", "value", "ai_write", "AI writes", "Asks the AI to write a short piece of text.", {
    inputs: [input("prompt", "string")],
    output: "string",
  }),
];

export const REGISTRY: ReadonlyMap<string, BrickDef> = new Map(BRICKS.map((b) => [b.type, b]));

export const ALL_BRICKS: readonly BrickDef[] = BRICKS;

export function getBrick(type: string): BrickDef | undefined {
  return REGISTRY.get(type);
}

/** A socket accepts a value when either side is `any` or the types match. */
export function typesCompatible(socket: ValueType, output: ValueType): boolean {
  return socket === "any" || output === "any" || socket === output;
}
