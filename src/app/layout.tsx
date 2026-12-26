import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import Script from "next/script";
import { Immersive } from "@/components/Immersive";
import { ScrambleFx } from "@/components/ScrambleFx";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

const display = Space_Grotesk({ variable: "--font-display", subsets: ["latin"] });
const code = JetBrains_Mono({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL("https://brickflow.fun"),
  title: { default: "BrickFlow — Build your crypto logic. Brick by brick.", template: "%s · BrickFlow" },
  description:
    "Snap together event, logic, agent and action bricks to build crypto automations and AI agents on Solana and Elysium. No code, no seed phrases.",
  icons: { icon: "/favicon.png" },
  openGraph: { images: ["/banner.png"] },
  twitter: { card: "summary_large_image", images: ["/banner.png"] },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#020a18" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${code.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <Script src="/token-links.js" strategy="beforeInteractive" />
        <Immersive />
        <SiteHeader />
        <main className="site-content flex-1">{children}</main>
        <SiteFooter />
        <ScrambleFx />
      </body>
    </html>
  );
}
