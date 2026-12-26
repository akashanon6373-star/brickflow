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
              {[0, 1, 2, 3].map((repeat) => (
                <span className="launch-ticker-repeat" key={repeat}>
                  <span>Launch through official platforms</span><b>✦</b>
                  <span>Launch on Solana</span><b>✦</b>
                  <span>Review before you sign</span><b>✦</b>
                </span>
              ))}
            </span>
          ))}
        </div>
        <span className="sr-only">Launch on Solana. Review every launch before signing.</span>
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
