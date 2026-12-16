import type { Metadata } from "next";
import { CloudAccount } from "@/components/CloudAccount";

export const metadata: Metadata = { title: "Trade approvals" };

export default function ApprovalsPage() {
  return (
    <div className="wrap py-10">
      <p className="eyebrow">Cloud</p>
      <h1 className="h2 mt-1">Review trade approvals.</h1>
      <p className="lede mt-3 max-w-2xl">Live buy/sell triggers can propose trades, but nothing moves until you review the quote and sign in your own wallet.</p>
      <div className="mt-8">
        <CloudAccount />
      </div>
    </div>
  );
}
