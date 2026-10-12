import Link from "next/link";
import { Program } from "@/components/Bricks";
import { previewWorkspace } from "@/components/brickText";
import { LiveDemo } from "@/components/LiveDemo";
import { Mascot } from "@/components/Mascot";
import { PromptBox } from "@/components/PromptBox";
import { TemplateCard } from "@/components/TemplateCard";
import { ALL_BRICKS } from "@/engine/registry";
import type { BlockSpec } from "@/engine/spec";
import { TEMPLATES } from "@/engine/templates";

const msg = (template: string): BlockSpec => ({ type: "message", fields: { template } });
const num = (value: number): BlockSpec => ({ type: "number", fields: { value } });

const TICKER = [
  "$BRIK volume crossed $12.5K",
  "Herald posted a community update",
  "$STUD saw a $6,000 buy",
  "Whale alert raised on $BRIK",
  "$SNAP reached 100 holders",
  "Treasurer proposed 0.01 SOL — waiting for a signature",
  "Digest posted for $BRIK",
];

const STEPS: { title: string; body: string; spec: BlockSpec[] | null }[] = [
  {
    title: "Say it",
    body: "One sentence, in your own words. Or start from a template.",
    spec: null,
  },
  {
    title: "See it",
    body: "It becomes bricks you can read. Only registered bricks, and every program is validated.",
    spec: [{ type: "on_buy", fields: { minUsd: 5000, token: "ANY" } }, { type: "alert", fields: { level: "warning" }, inputs: { message: msg("Large buy: {amount}") } }],
  },
  {
    title: "Test it",
    body: "Fire a simulated event, watch each brick light up, and read the receipt.",
    spec: null,
  },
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
    { value: ALL_BRICKS.length, label: "typed bricks" },
    { value: categories, label: "brick categories" },
    { value: TEMPLATES.length, label: "starter templates" },
    { value: 0, label: "keys we hold" },
  ];

  return (
    <>
      <div className="ticker" aria-hidden="true">
        <div className="ticker-track text-[0.8rem] font-bold">
          {[...TICKER, ...TICKER].map((item, i) => (
            <span key={i} className="flex items-center gap-2 whitespace-nowrap">
              <span className="tag tag-demo">Demo</span>
              {item}
            </span>
          ))}
        </div>
      </div>

      <section className="dots">
        <div className="wrap flex flex-col items-center gap-7 pb-16 pt-12 text-center">
          <div className="flex flex-wrap justify-center gap-2">
            <span className="pill">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-ink bg-lime" />
              Visual crypto automation studio
            </span>
            <span className="pill">Built for Solana</span>
          </div>
          <Mascot size={104} className="bob" />
          <h1 className="display">
            Build your crypto logic. <span className="pop">Brick by brick.</span>
          </h1>
          <p className="lede max-w-xl">
            Say what should happen. BrickFlow turns it into bricks you can read, test against simulated events, and run as an
            agent. No code, no seed phrases.
          </p>
          <PromptBox />
          <div className="flex flex-wrap items-center justify-center gap-3">
            <span className="text-sm font-bold text-muted">Rather snap it together yourself?</span>
            <Link href="/build" className="btn btn-sm">
              Open the builder
            </Link>
            <Link href="/templates" className="btn btn-sm btn-primary">
              Pick a template
            </Link>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <span className="pill">Validated before it runs</span>
            <span className="pill">Signed only in your wallet</span>
            <span className="pill">Done only when confirmed</span>
          </div>
        </div>
      </section>

      <div className="wrap -mt-6">
        <dl className="card grid grid-cols-2 divide-ink overflow-hidden md:grid-cols-4">
          {stats.map((stat, i) => (
            <div key={stat.label} className={`p-5 ${i % 2 ? "border-l-[2.4px]" : ""} ${i > 1 ? "border-t-[2.4px] md:border-t-0" : ""} ${i === 2 ? "md:border-l-[2.4px]" : ""} border-ink`}>
              <dd className="text-4xl font-extrabold tracking-tighter">{stat.value}</dd>
              <dt className="eyebrow mt-1">{stat.label}</dt>
            </div>
          ))}
        </dl>
      </div>

      <section className="wrap mt-20">
        <p className="eyebrow">See it run</p>
        <h2 className="h2 mt-2 max-w-2xl">This is the real interpreter, not a video.</h2>
        <p className="lede mt-3 max-w-2xl">Every run returns a receipt: what triggered it, which bricks ran, which were skipped, and what came out.</p>
        <div className="mt-7">
          <LiveDemo />
        </div>
      </section>

      <section className="wrap mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="h2">Start from a template</h2>
          <Link href="/templates" className="btn btn-sm">
            See all {TEMPLATES.length} →
          </Link>
        </div>
        <div className="mt-7 grid gap-6 md:grid-cols-3">
          {TEMPLATES.slice(0, 3).map((template) => (
            <TemplateCard key={template.id} template={template} />
          ))}
        </div>
      </section>

      <section className="wrap mt-20">
        <h2 className="h2">How it works</h2>
        <ol className="mt-7 grid gap-6 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="card flex min-w-0 flex-col gap-3 p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full border-[2.4px] border-ink bg-amber font-extrabold">{i + 1}</span>
              <h3 className="text-2xl font-extrabold tracking-tight">{step.title}</h3>
              <div className="dots min-h-28 min-w-0 rounded-[11px] border-2 border-ink p-3">
                {i === 0 && <p className="text-[0.95rem] font-bold">“When someone buys more than $5k, raise an alert.”</p>}
                {step.spec && <Program ws={previewWorkspace({ stacks: [step.spec] })} />}
                {i === 2 && (
                  <ul className="space-y-1.5 text-sm font-bold">
                    <li>✓ Simulated $6,000 buy</li>
                    <li>✓ Alert brick ran</li>
                    <li>✓ Receipt saved</li>
                  </ul>
                )}
              </div>
              <p className="text-sm font-medium text-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="wrap mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="h2">What a program can do</h2>
          <Link href="/bricks" className="btn btn-sm">
            See all {ALL_BRICKS.length} bricks →
          </Link>
        </div>
        <div className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {ABILITIES.map((ability) => (
            <article key={ability.title} className="card flex min-w-0 flex-col gap-2 p-5">
              <h3 className="text-xl font-extrabold tracking-tight">{ability.title}</h3>
              <p className="text-sm font-medium text-muted">{ability.body}</p>
              <div className="mt-2 min-w-0">
                <Program ws={previewWorkspace({ stacks: [ability.spec] })} />
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="wrap mt-20">
        <div className="card card-cream p-6 md:p-9">
          <p className="eyebrow">The hard rules</p>
          <h2 className="h2 mt-2">Playful to build. Strict about money.</h2>
          <ul className="mt-7 grid gap-5 sm:grid-cols-2">
            {RULES.map((rule) => (
              <li key={rule.title} className="rounded-[11px] border-[2.4px] border-ink bg-paper p-4">
                <h3 className="font-extrabold">{rule.title}</h3>
                <p className="mt-1 text-sm font-medium text-muted">{rule.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="wrap mt-20 flex flex-col items-center gap-6 text-center">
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
      </section>
    </>
  );
}
