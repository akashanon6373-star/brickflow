export function TokenPromo() {
  return (
    <div className="card w-full max-w-2xl p-3 text-left sm:p-5">
      <p className="eyebrow">
        <span data-name suppressHydrationWarning>
          BrickFlow
        </span>{" "}
        token
      </p>
      <p className="mt-1 font-mono text-sm font-bold" data-ca suppressHydrationWarning>
        Coming soon
      </p>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold sm:mt-4 sm:gap-y-2">
        <a data-link="pumpfun" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Buy on Pump.fun ↗
        </a>
        <a data-link="jupiter" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Buy on Jupiter ↗
        </a>
        <a data-link="uniswap" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Buy on Uniswap ↗
        </a>
        <a data-link="pancakeswap" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Buy on PancakeSwap ↗
        </a>
        <a data-link="dexscreener" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          View chart ↗
        </a>
        <a data-link="x" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Follow on X ↗
        </a>
        <a data-link="telegram" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Join Telegram ↗
        </a>
      </div>
    </div>
  );
}
