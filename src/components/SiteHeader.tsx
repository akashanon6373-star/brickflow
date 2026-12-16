import Link from "next/link";
import { Mascot } from "./Mascot";

const LINKS = [
  { href: "/build", label: "Build" },
  { href: "/launch", label: "Launch" },
  { href: "/templates", label: "Templates" },
  { href: "/bricks", label: "Bricks" },
  { href: "/approvals", label: "Approvals" },
  { href: "/settings", label: "Settings" },
];

export function SiteHeader() {
  return (
    <header className="site-header sticky top-0 z-40 border-b border-rule bg-[rgba(2,10,24,0.58)] backdrop-blur-md">
      <div className="wrap flex items-center gap-4 pb-1 pt-3 md:pb-3">
        <Link href="/" className="flex items-center gap-2.5 text-[0.95rem] font-bold tracking-[0.28em]">
          <Mascot size={28} />
          <span>BRICKFLOW</span>
        </Link>
        <nav aria-label="Main" className="site-header-desktop-nav eyebrow">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="transition-colors hover:text-ink">
              {link.label}
            </Link>
          ))}
        </nav>
        <details className="mobile-menu">
          <summary className="mobile-menu-toggle" aria-label="Toggle navigation">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </summary>
          <nav aria-label="Mobile main" className="mobile-menu-panel eyebrow">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href}>
                {link.label}
              </Link>
            ))}
            <Link href="/build">Start building</Link>
          </nav>
        </details>
        <Link href="/build" className="site-header-cta btn btn-primary btn-sm">
          Start building
        </Link>
      </div>
    </header>
  );
}
