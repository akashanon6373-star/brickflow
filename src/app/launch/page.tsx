import type { Metadata } from "next";
import { Launchpad } from "@/components/Launchpad";

export const metadata: Metadata = { title: "Launch" };

export default function LaunchPage() {
  return (
    <div className="launch-page-shell">
      <div className="launch-ticker">
        <div className="launch-ticker-track" aria-hidden="true">
          {[0, 1].map((copy) => (
            <span className="launch-ticker-copy" key={copy}>
              <span>Launch through official platforms</span><b>✦</b>
              <span>Pump.fun on Solana</span><b>✦</b>
              <span>Montra on Elysium</span><b>✦</b>
              <span>Review before you sign</span><b>✦</b>
            </span>
          ))}
        </div>
        <span className="sr-only">Pump.fun on Solana. Montra on Elysium. Review every launch before signing.</span>
      </div>
      <section className="launch-container launch-intro">
        <p className="eyebrow">Coin launchpad</p>
        <h1 className="launch-display">Launch a coin</h1>
        <p className="launch-subtitle">Name, symbol, image — then review and sign on your launch platform.</p>
      </section>
      <div className="launch-container launch-workspace">
        <Launchpad />
      </div>
    </div>
  );
}
