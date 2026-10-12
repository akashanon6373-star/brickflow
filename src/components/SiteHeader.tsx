import Link from "next/link";
import { Mascot } from "./Mascot";

const LINKS = [
  { href: "/build", label: "Build" },
  { href: "/templates", label: "Templates" },
  { href: "/bricks", label: "Bricks" },
  { href: "/settings", label: "Settings" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 bg-paper">
      <div className="bg-lime border-b-[2.4px] border-ink">
        <p className="wrap flex flex-wrap items-center justify-center gap-x-2 gap-y-1 py-1.5 text-center text-[0.82rem] font-bold">
          <span className="tag">Test mode</span>
          Runs here use simulated events. Nothing touches real money.
        </p>
      </div>
      <div className="border-b-[2.4px] border-ink">
        <div className="wrap flex items-center gap-3 py-3">
          <Link href="/" className="flex items-center gap-2 font-extrabold tracking-[0.08em]">
            <Mascot size={30} />
            <span>BRICKFLOW</span>
          </Link>
          <nav aria-label="Main" className="ml-3 hidden items-center gap-6 text-[0.95rem] font-bold md:flex">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} className="hover:underline decoration-[3px] underline-offset-4">
                {link.label}
              </Link>
            ))}
          </nav>
          <Link href="/build" className="btn btn-primary ml-auto">
            Start building
          </Link>
        </div>
        <nav aria-label="Main" className="wrap flex gap-5 overflow-x-auto pb-2.5 text-[0.9rem] font-bold md:hidden">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
