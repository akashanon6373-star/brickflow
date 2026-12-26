import Link from "next/link";
import { Mascot } from "./Mascot";

const COLUMNS = [
  {
    title: "Build",
    links: [
      { href: "/build", label: "Builder" },
      { href: "/templates", label: "Templates" },
      { href: "/bricks", label: "All bricks" },
    ],
  },
  {
    title: "Run",
    links: [
      { href: "/build#test", label: "Test runs" },
      { href: "/settings", label: "Integrations" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="relative z-[1] mt-20 border-t border-rule bg-cream">
      <div className="wrap grid gap-10 py-12 md:grid-cols-[1.6fr_1.2fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2 font-bold tracking-[0.08em]">
            <Mascot size={30} />
            <span data-name suppressHydrationWarning>
              BRICKFLOW
            </span>
          </div>
          <p className="mt-3 max-w-md text-sm font-medium text-muted">
            A visual studio for crypto automations and AI agents across Solana and Elysium. Test runs use simulated events
            and demo data is always labelled. Agents can only propose transfers; a person signs. Nothing here is financial
            advice.
          </p>
        </div>
        <div>
          <p className="eyebrow">
            <span data-name suppressHydrationWarning>
              BRICKFLOW
            </span>{" "}
            token
          </p>
          <p className="mt-2 font-mono text-xs font-bold" data-ca-short suppressHydrationWarning>
            Soon
          </p>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-bold">
            <a data-link="pumpfun" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              Pump.fun
            </a>
            <a data-link="jupiter" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              Jupiter
            </a>
            <a data-link="uniswap" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              Uniswap
            </a>
            <a data-link="pancakeswap" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              PancakeSwap
            </a>
            <a data-link="dexscreener" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              DexScreener
            </a>
            <a data-link="x" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              Follow on X
            </a>
            <a data-link="telegram" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              Telegram
            </a>
            <a data-link="website" hidden suppressHydrationWarning href="#" target="_blank" rel="noopener noreferrer" className="hover:underline">
              Website
            </a>
          </div>
        </div>
        {COLUMNS.map((column) => (
          <div key={column.title}>
            <p className="eyebrow">{column.title}</p>
            <ul className="mt-3 space-y-2 text-sm font-bold">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="hover:underline decoration-[3px] underline-offset-4">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-rule">
        <p className="wrap py-4 text-xs font-bold text-muted">
          BrickFlow is not affiliated with the LEGO Group. Brick styling is original and generic.
        </p>
      </div>
    </footer>
  );
}
