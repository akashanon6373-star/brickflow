import { specToWorkspace, type ProgramSpec } from "@/engine/spec";
import type { Workspace } from "@/engine/types";

/**
 * How each brick reads on screen. `{name}` is replaced by that field or socket.
 * A brick missing from this map falls back to its registry label followed by its fields and sockets.
 */
export const BRICK_TEXT: Record<string, string> = {
  on_buy: "when a buy ≥ $ {minUsd} hits {token}",
  on_sell: "when a sell ≥ $ {minUsd} hits {token}",
  on_volume: "when {token} volume crosses $ {threshold}",
  on_holders: "when {token} reaches {count} holders",
  on_timer: "every {seconds} seconds",
  on_webhook: "when webhook {name} arrives",
  on_manual: "when {label} is pressed",
  if: "if {condition}",
  if_else: "if {condition}",
  repeat: "repeat {times} times",
  wait: "wait {seconds} seconds",
  stop: "stop",
  compare: "{a} {op} {b}",
  logic_and: "{a} and {b}",
  logic_or: "{a} or {b}",
  logic_not: "not {value}",
  math: "{a} {op} {b}",
  number: "{value}",
  boolean: "{value}",
  text: "{value}",
  message: "{template}",
  set_var: "set {name} to {value}",
  get_var: "var {name}",
  change_var: "change {name} by {by}",
  event_field: "trade {field}",
  program_enabled: "program is enabled",
  join_text: "join {a} {b}",
  timestamp: "current time",
  agent_create: "create agent {name} as {role}",
  agent_personality: "{name} feels {mood}",
  agent_instructions: "{name} follows {instructions}",
  agent_summarize: "{name} summarizes {subject}",
  agent_ask: "{name} answers {question}",
  agent_remember: "{name} remembers {key} = {value}",
  agent_recall: "{name} recalls {key}",
  agent_decide: "{name} decides {decision} because {reason}",
  token_price: "price of {token}",
  token_volume: "24h volume of {token}",
  token_holders: "holders of {token}",
  token_liquidity: "liquidity of {token}",
  token_market_cap: "market cap of {token}",
  prepare_buy: "prepare buy $ {usd} of {token}",
  prepare_sell: "prepare sell $ {usd} of {token}",
  propose_transfer: "propose {sol} SOL to {to} memo {memo}",
  post_feed: "post {message} to feed",
  alert: "prepare {level} alert {message}",
  create_task: "create task {title}",
  send_webhook: "send {body} to {url}",
  notify: "notify me {message}",
  log: "log {message}",
  record_result: "record {status} {note}",
  ai_write: "AI writes {prompt}",
};

/** Bricks that are just a literal: shown as the bare value instead of a nested brick. */
export const LITERALS = new Set(["number", "boolean", "text", "message"]);

/** Builds a workspace with stable ids (b1, b2, …) so previews render identically on the server and in the browser. */
export function previewWorkspace(spec: ProgramSpec): Workspace {
  let n = 0;
  const result = specToWorkspace(spec, undefined, () => `b${++n}`);
  return result.ok ? result.workspace : { blocks: {}, roots: [] };
}
