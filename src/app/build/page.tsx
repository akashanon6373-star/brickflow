import type { Metadata } from "next";
import { Suspense } from "react";
import { Builder } from "@/components/Builder";

export const metadata: Metadata = { title: "Builder" };

export default function BuildPage() {
  return (
    <Suspense fallback={<p className="wrap py-16 font-bold text-muted">Loading the builder…</p>}>
      <Builder />
    </Suspense>
  );
}
