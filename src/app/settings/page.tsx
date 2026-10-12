import type { Metadata } from "next";
import { Integrations } from "@/components/Integrations";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="wrap py-10">
      <p className="eyebrow">Settings</p>
      <h1 className="h2 mt-1">What is switched on.</h1>
      <p className="lede mt-3 max-w-2xl">
        Secrets are set as server environment variables and never reach the browser. Anything not configured runs in a
        labelled demo mode.
      </p>
      <div className="mt-8">
        <Integrations />
      </div>
    </div>
  );
}
