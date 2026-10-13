import Link from "next/link";
import { Program } from "@/components/Bricks";
import { previewWorkspace } from "@/components/brickText";
import { Immersive, type Chapter } from "@/components/Immersive";
import { LiveDemo } from "@/components/LiveDemo";
import { PromptBox } from "@/components/PromptBox";
import { TemplateCard } from "@/components/TemplateCard";
import { ALL_BRICKS } from "@/engine/registry";
import type { BlockSpec } from "@/engine/spec";
import { TEMPLATES } from "@/engine/templates";

const msg = (template: string): BlockSpec => ({ type: "message", fields: { template } });
const num = (value: number): BlockSpec => ({ type: "number", fields: { value } });

const CHAPTERS: Chapter[] = [
  { id: "build", label: "Build" },
  { id: "say", label: "Say it" },
  { id: "run", label: "See it run" },
  { id: "templates", label: "Templates" },
  { id: "bricks", label: "Bricks" },
  { id: "rules", label: "Rules" },
  { id: "start", label: "Start" },
];

const ABILITIES: { title: string; body: string; spec: BlockSpec[] }[] = [
  {
    title: "React to buys and sells",
    body: "Start when a trade of a certain size hits a token.",
    spec: [{ type: "on_buy", fields: { minUsd: 5000, token: "BRIK" } }, { type: "notify", inputs: { message: msg("Buy of {amount}") } }],
  },
  {
    title: "Watch volume and holders",
    body: "Run a stack the moment a number crosses a level.",
    spec: [{ type: "on_holders", fields: { token: "ANY", count: 100 } }, { type: "post_feed", inputs: { message: msg("{holders} holders!") } }],
  },
  {
    title: "Give an agent a voice",
    body: "Named agents with a personality, instructions and memory.",
    spec: [
      { type: "on_manual", fields: { label: "Run" } },
      { type: "agent_create", fields: { name: "Herald", role: "community manager" } },
      { type: "agent_personality", fields: { name: "Herald", mood: "hype" } },
    ],
  },
  {
    title: "Branch on anything",
    body: "If, else, repeat, compare and maths, all type-checked.",
    spec: [
      { type: "on_buy", fields: { minUsd: 0, token: "ANY" } },
      {
        type: "if",
        inputs: { condition: { type: "compare", fields: { op: ">" }, inputs: { a: { type: "event_field", fields: { field: "amount" } }, b: num(20000) } } },
        slots: { then: [{ type: "alert", fields: { level: "critical" }, inputs: { message: msg("Whale!") } }] },
      },
    ],
  },
  {
    title: "Propose a payout",
    body: "Agents can only propose. A person reviews and signs.",
    spec: [
      { type: "on_buy", fields: { minUsd: 10000, token: "ANY" } },
      { type: "propose_transfer", fields: { to: "{wallet}", memo: "" }, inputs: { sol: num(0.01) } },
    ],
  },
  {
    title: "Tell the world",
    body: "Post to the feed, raise alerts, create tasks, call webhooks.",
    spec: [
      { type: "on_timer", fields: { seconds: 3600 } },
      { type: "send_webhook", fields: { url: "https://discord.com/api/webhooks/…" }, inputs: { body: msg("Hourly update") } },
    ],
  },
];

const RULES = [
  { title: "No keys, ever", body: "No seed phrase or private key is requested, stored or sent. Signing happens in your wallet." },
  { title: "Human in the loop", body: "Agents can only propose money movements. A person approves each one." },
  { title: "Verified, not assumed", body: "A launch or transfer is done only after the chain confirms it." },
  { title: "Honest numbers", body: "Prices, volume and holders are never invented. Demo data is always labelled." },
];

export default function Home() {
  const categories = new Set(ALL_BRICKS.map((brick) => brick.category)).size;
  const stats = [
    { value: ALL_BRICKS.length, label: "Typed bricks" },
    { value: categories, label: "Categories" },
    { value: TEMPLATES.length, label: "Templates" },
    { value: 0, label: "Keys we hold" },
  ];

  return (
    <>
      <Immersive chapters={CHAPTERS} />

      <section id="build" className="chapter text-center">
        <div className="hero-copy wrap flex flex-col items-center gap-4 sm:gap-6">
          <p className="eyebrow">Visual crypto automation studio · Solana</p>
          <h1 className="display max-w-3xl">
            We build crypto logic <span className="pop">brick by brick</span>
          </h1>
          <p className="lede max-w-xl">
            Say what should happen. BrickFlow turns it into bricks you can read, test against simulated events, and run as an
            agent. No code, no seed phrases.
          </p>
          <div className="flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
            <Link href="/build" className="btn btn-primary">
              ⁝ Explore the builder
            </Link>
            <Link href="/templates" className="btn">
              Pick a template
            </Link>
          </div>
        </div>
      </section>

      <section id="say" className="chapter">
        <div className="hero-copy wrap flex flex-col items-center gap-6 text-center">
          <p className="eyebrow">01 · Say it</p>
          <h2 className="h2 max-w-2xl">One sentence becomes a program</h2>
          <p className="lede max-w-xl">Only registered bricks are used, and every program is validated before you see it.</p>
          <PromptBox />
        </div>
      </section>

      <section id="run" className="chapter">
        <div className="wrap">
          <p className="eyebrow">02 · See it run</p>
          <h2 className="h2 mt-2 max-w-2xl">This is the real interpreter, not a video</h2>
          <p className="lede mt-3 max-w-2xl">Every run returns a receipt: what triggered it, which bricks ran, which were skipped, and what came out.</p>
          <div className="mt-7">
            <LiveDemo />
          </div>
        </div>
      </section>

      <section id="templates" className="chapter">
        <div className="wrap">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">03 · Templates</p>
              <h2 className="h2 mt-2">Start from a working program</h2>
            </div>
            <Link href="/templates" className="btn btn-sm">
              See all {TEMPLATES.length} →
            </Link>
          </div>
          <div className="mt-7 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {TEMPLATES.slice(0, 3).map((template, i) => (
              <div key={template.id} className={`grid min-w-0 ${i === 2 ? "md:max-lg:col-span-2" : ""}`}>
                <TemplateCard template={template} />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="bricks" className="chapter">
        <div className="wrap">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">04 · Bricks</p>
              <h2 className="h2 mt-2">What a program can do</h2>
            </div>
            <Link href="/bricks" className="btn btn-sm">
              See all {ALL_BRICKS.length} bricks →
            </Link>
          </div>
          <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {ABILITIES.map((ability) => (
              <article key={ability.title} className="card flex min-w-0 flex-col gap-2 p-5">
                <h3 className="text-lg font-bold">{ability.title}</h3>
                <p className="text-sm text-muted">{ability.body}</p>
                <div className="mt-2 min-w-0">
                  <Program ws={previewWorkspace({ stacks: [ability.spec] })} />
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="rules" className="chapter">
        <div className="wrap">
          <p className="eyebrow">05 · The hard rules</p>
          <h2 className="h2 mt-2">Playful to build. Strict about money.</h2>
          <ul className="mt-7 grid gap-5 sm:grid-cols-2">
            {RULES.map((rule) => (
              <li key={rule.title} className="card p-5">
                <h3 className="font-bold">{rule.title}</h3>
                <p className="mt-1 text-sm text-muted">{rule.body}</p>
              </li>
            ))}
          </ul>
          <dl className="card mt-5 grid grid-cols-2 md:grid-cols-4">
            {stats.map((stat, i) => (
              <div key={stat.label} className={`border-rule p-5 ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t md:border-t-0" : ""} ${i === 2 ? "md:border-l" : ""}`}>
                <dd className="text-4xl font-bold">{stat.value}</dd>
                <dt className="eyebrow mt-1">{stat.label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="start" className="chapter text-center">
        <div className="hero-copy wrap flex flex-col items-center gap-6">
          <p className="eyebrow">06 · Start</p>
          <h2 className="display">
            Your logic. <span className="pop">Your bricks.</span>
          </h2>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/build" className="btn btn-primary">
              Build it →
            </Link>
            <Link href="/templates" className="btn">
              Browse templates
            </Link>
          </div>
        </div>
        <p className="wrap absolute inset-x-0 bottom-[68px] text-[0.7rem] leading-relaxed text-muted">
          Test runs use simulated events. Nothing here is financial advice. BrickFlow is not affiliated with the LEGO Group.
        </p>
      </section>
    </>
  );
}
