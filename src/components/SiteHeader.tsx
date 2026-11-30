import Link from "next/link";
import { Mascot } from "./Mascot";

const LINKS = [
  { href: "/build", label: "Build" },
  { href: "/launch", label: "Launch" },
  { href: "/templates", label: "Templates" },
  { href: "/bricks", label: "Bricks" },
  { href: "/settings", label: "Settings" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-[rgba(2,10,24,0.72)] backdrop-blur-md">
      <div className="wrap flex items-center gap-4 pb-1 pt-3 md:pb-3">
        <Link href="/" className="flex items-center gap-2.5 text-[0.95rem] font-bold tracking-[0.28em]">
          <Mascot size={28} />
          <span>BRICKFLOW</span>
        </Link>
        <nav aria-label="Main" className="eyebrow ml-auto hidden items-center gap-6 md:flex">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="transition-colors hover:text-ink">
              {link.label}
            </Link>
          ))}
        </nav>
        <Link href="/build" className="btn btn-primary btn-sm ml-auto md:ml-2">
          Start building
        </Link>
      </div>
      <nav aria-label="Main" className="eyebrow wrap flex justify-between gap-2 overflow-x-auto md:hidden">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="py-3">
            {link.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
