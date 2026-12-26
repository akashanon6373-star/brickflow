"use client";

import { SolanaLaunch } from "./SolanaLaunch";

export function Launchpad() {
  return (
    <div className="launchpad">
      <div className="launch-form">
        <SolanaLaunch />
      </div>

      <ol className="launch-steps">
        {[
          ["01", "Add details"],
          ["02", "Review launch"],
          ["03", "Sign & verify"],
        ].map(([number, label]) => (
          <li key={number}>
            <span>{number}</span>
            <strong>{label}</strong>
          </li>
        ))}
      </ol>
    </div>
  );
}
