import type { Metadata } from "next";
import { Launchpad } from "@/components/Launchpad";

export const metadata: Metadata = { title: "Launch" };

export default function LaunchPage() {
  return (
    <div className="wrap py-10">
      <p className="eyebrow">Coin launchpad</p>
      <h1 className="h2 mt-1">Create. Review. Deploy.</h1>
      <p className="lede mt-3 max-w-3xl">
        Launch a coin on Solana or Elysium with a complete setup flow. Every deployment is prepared, reviewed, signed by
        your wallet and checked back against the chain.
      </p>
      <div className="mt-8">
        <Launchpad />
      </div>
    </div>
  );
}
