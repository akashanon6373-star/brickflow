import type { BlockSpec, ProgramSpec } from "./spec";
import type { FieldValue } from "./types";

export interface Template {
  id: string;
  name: string;
  description: string;
  tags: string[];
  spec: ProgramSpec;
}

const b = (
  type: string,
  fields?: Record<string, FieldValue>,
  inputs?: Record<string, BlockSpec>,
  slots?: Record<string, BlockSpec[]>,
): BlockSpec => ({ type, fields, inputs, slots });

const msg = (template: string) => b("message", { template });
const num = (value: number) => b("number", { value });
const record = (status: string, note: string) => b("record_result", { status }, { note: msg(note) });
const enabled = () => b("program_enabled");

export const TEMPLATES: Template[] = [
  {
    id: "volume-spike-feed",
    name: "Volume Spike → Activity Feed",
    description:
      "When volume crosses $10,000, check the program is enabled, generate a message, post it to the feed and record the result.",
    tags: ["volume", "feed"],
    spec: {
      name: "Volume Spike → Activity Feed",
      stacks: [
        [
          b("on_volume", { token: "ANY", threshold: 10_000 }),
          b("if", undefined, { condition: enabled() }, {
            then: [
              b("set_var", { name: "msg" }, { value: msg("🚀 ${token} volume just crossed {volume}!") }),
              b("post_feed", undefined, { message: b("get_var", { name: "msg" }) }),
              record("success", "volume alert posted for {token}"),
            ],
          }),
        ],
      ],
    },
  },
  {
    id: "holders-community-agent",
    name: "100 Holders Community Agent",
    description:
      "At 100 holders an agent with a friendly personality writes a community update, posts it, and remembers the milestone.",
    tags: ["holders", "agent"],
    spec: {
      name: "100 Holders Community Agent",
      stacks: [
        [
          b("on_holders", { token: "ANY", count: 100 }),
          b("agent_create", { name: "Herald", role: "community manager" }),
          b("agent_personality", { name: "Herald", mood: "friendly" }),
          b("agent_instructions", {
            name: "Herald",
            instructions: "Celebrate milestones, thank holders, never give financial advice.",
          }),
          b("post_feed", undefined, { message: b("agent_summarize", { name: "Herald", subject: "a community update" }) }),
          b("agent_remember", { name: "Herald", key: "last_milestone" }, { value: msg("{holders} holders on {token}") }),
          b("agent_decide", { name: "Herald", decision: "ACT" }, { reason: msg("{token} reached {holders} holders") }),
          record("success", "community update posted"),
        ],
      ],
    },
  },
  {
    id: "whale-buy-watch",
    name: "Whale Buy Watch",
    description: "Buys of $5k+ raise an alert; buys above $20k escalate to a critical alert and a follow-up task.",
    tags: ["buy", "alert"],
    spec: {
      name: "Whale Buy Watch",
      stacks: [
        [
          b("on_buy", { minUsd: 5000, token: "ANY" }),
          b(
            "if_else",
            undefined,
            { condition: b("compare", { op: ">" }, { a: b("event_field", { field: "amount" }), b: num(20_000) }) },
            {
              then: [
                b("alert", { level: "critical" }, { message: msg("🐋 Whale buy: {amount} of ${token}") }),
                b("create_task", undefined, { title: msg("Check wallet {wallet} after whale buy") }),
              ],
              else: [b("alert", { level: "warning" }, { message: msg("Large buy: {amount} of ${token}") })],
            },
          ),
          record("success", "buy of {amount} classified"),
        ],
      ],
    },
  },
  {
    id: "guarded-buy-preview",
    name: "Guarded Buy Preview",
    description:
      "On a buy, if the program is enabled and volume is high, prepare a buy for a person to review. Live deployments create a pending approval; the person must sign it.",
    tags: ["buy", "preview"],
    spec: {
      name: "Guarded Buy Preview",
      stacks: [
        [
          b("on_buy", { minUsd: 1000, token: "ANY" }),
          b(
            "if_else",
            undefined,
            {
              condition: b("logic_and", undefined, {
                a: enabled(),
                b: b("compare", { op: "≥" }, { a: b("token_volume", { token: "ANY" }), b: num(50_000) }),
              }),
            },
            {
              then: [b("prepare_buy", { token: "ANY" }, { usd: num(25) }), record("success", "buy approval queued for {token}")],
              else: [record("skipped", "conditions not met for {token}")],
            },
          ),
        ],
      ],
    },
  },
  {
    id: "daily-digest",
    name: "Scheduled Token Digest",
    description: "On a timer, read the token's price and volume, have the AI write a short digest, and post it.",
    tags: ["timer", "ai"],
    spec: {
      name: "Scheduled Token Digest",
      stacks: [
        [
          b("on_timer", { seconds: 3600 }),
          b("set_var", { name: "price" }, { value: b("token_price", { token: "BRIK" }) }),
          b("set_var", { name: "volume" }, { value: b("token_volume", { token: "BRIK" }) }),
          b("post_feed", undefined, {
            message: b("ai_write", undefined, {
              prompt: msg("Write a two sentence digest for $BRIK. Price {price} USD, 24h volume {volume} USD."),
            }),
          }),
          record("success", "digest posted"),
        ],
      ],
    },
  },
  {
    id: "webhook-relay",
    name: "Webhook → Discord Relay",
    description: "When a signed webhook arrives, forward a formatted message to a Discord webhook and log it.",
    tags: ["webhook"],
    spec: {
      name: "Webhook → Discord Relay",
      stacks: [
        [
          b("on_webhook", { name: "announce" }),
          b("send_webhook", { url: "https://discord.com/api/webhooks/your-webhook" }, { body: msg("📣 {name} webhook received") }),
          b("log", undefined, { message: msg("relayed {name}") }),
          record("success", "webhook relayed"),
        ],
      ],
    },
  },
  {
    id: "buyer-reward-proposal",
    name: "Big Buyer Reward Proposal",
    description:
      "After a large buy, an agent proposes a small SOL reward to the buyer. A person must approve and sign it in their wallet.",
    tags: ["buy", "transfer"],
    spec: {
      name: "Big Buyer Reward Proposal",
      stacks: [
        [
          b("on_buy", { minUsd: 10_000, token: "ANY" }),
          b("agent_create", { name: "Treasurer", role: "assistant" }),
          b("agent_decide", { name: "Treasurer", decision: "ESCALATE" }, { reason: msg("{amount} buy of ${token}; reward needs approval") }),
          b("propose_transfer", { to: "{wallet}", memo: "Thanks for the {amount} buy" }, { sol: num(0.01) }),
          b("notify", undefined, { message: msg("A reward is waiting for your approval.") }),
          record("success", "reward proposed"),
        ],
      ],
    },
  },
];
