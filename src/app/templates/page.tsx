import type { Metadata } from "next";
import { TemplateCard } from "@/components/TemplateCard";
import { TEMPLATES } from "@/engine/templates";

export const metadata: Metadata = { title: "Templates" };

export default function TemplatesPage() {
  return (
    <div className="wrap py-10">
      <p className="eyebrow">Templates</p>
      <h1 className="h2 mt-1">Starter programs you can open and change.</h1>
      <p className="lede mt-3 max-w-2xl">Each one is validated the same way as an AI-built program, and runs in the test environment.</p>
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {TEMPLATES.map((template) => (
          <TemplateCard key={template.id} template={template} />
        ))}
      </div>
    </div>
  );
}
