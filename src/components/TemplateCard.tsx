import Link from "next/link";
import type { Template } from "@/engine/templates";
import { Program } from "./Bricks";
import { previewWorkspace } from "./brickText";

export function TemplateCard({ template }: { template: Template }) {
  return (
    <article className="card flex min-w-0 flex-col overflow-hidden">
      <div className="dots max-h-64 min-w-0 overflow-hidden border-b-[2.4px] border-ink p-4">
        <Program ws={previewWorkspace(template.spec)} />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {template.tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
        </div>
        <h3 className="text-lg font-extrabold leading-tight tracking-tight">{template.name}</h3>
        <p className="text-sm font-medium text-muted">{template.description}</p>
        <Link href={`/build?template=${template.id}`} className="btn btn-sm mt-auto self-start">
          Open in builder →
        </Link>
      </div>
    </article>
  );
}
