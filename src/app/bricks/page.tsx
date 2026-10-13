import type { Metadata } from "next";
import { CATEGORY_CODE } from "@/components/Bricks";
import { ALL_BRICKS } from "@/engine/registry";
import type { Category } from "@/engine/types";

export const metadata: Metadata = { title: "Bricks" };

const CATEGORIES: { id: Category; name: string; blurb: string }[] = [
  { id: "event", name: "Events", blurb: "Start a stack. Nothing snaps above them." },
  { id: "logic", name: "Logic", blurb: "Branch, repeat, wait, compare and calculate." },
  { id: "data", name: "Data", blurb: "Text, variables and details of the triggering event." },
  { id: "agent", name: "Agents", blurb: "Named agents with a personality, instructions and memory." },
  { id: "crypto", name: "Crypto", blurb: "Token numbers, previews and transfer proposals." },
  { id: "action", name: "Actions", blurb: "Post, alert, notify, log and call webhooks." },
];

const SHAPE: Record<string, string> = {
  event: "starts a stack",
  statement: "snaps in a stack",
  cap: "ends a stack",
  value: "fits a socket",
};

export default function BricksPage() {
  return (
    <div className="wrap py-10">
      <p className="eyebrow">Brick reference</p>
      <h1 className="h2 mt-1">All {ALL_BRICKS.length} bricks.</h1>
      <p className="lede mt-3 max-w-2xl">Bricks only snap where their types are compatible, so most mistakes are impossible to build.</p>

      <nav aria-label="Categories" className="mt-6 flex flex-wrap gap-2">
        {CATEGORIES.map((category) => (
          <a key={category.id} href={`#${category.id}`} className="pill" style={{ background: `var(--cat-${category.id})`, color: "var(--on-bright)" }}>
            {category.name}
          </a>
        ))}
      </nav>

      {CATEGORIES.map((category) => {
        const bricks = ALL_BRICKS.filter((brick) => brick.category === category.id);
        return (
          <section key={category.id} id={category.id} className="mt-12 scroll-mt-40">
            <h2 className="text-3xl font-bold tracking-normal">
              {category.name} <span className="text-muted">· {bricks.length}</span>
            </h2>
            <p className="mt-1 font-medium text-muted">{category.blurb}</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {bricks.map((brick) => (
                <article key={brick.type} className="card flex min-w-0 flex-col gap-2 p-4">
                  <div className="brick" data-cat={brick.category}>
                    <div className="brick-row">
                      <span className="brick-code">{CATEGORY_CODE[brick.category]}</span>
                      {brick.label}
                    </div>
                  </div>
                  <p className="text-sm font-medium">{brick.description}</p>
                  <p className="mono mt-auto text-[0.7rem] text-muted">
                    {SHAPE[brick.shape]}
                    {brick.output ? ` · gives ${brick.output}` : ""}
                    {brick.inputs.length > 0 ? ` · takes ${brick.inputs.map((input) => `${input.name}:${input.type}`).join(", ")}` : ""}
                  </p>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
