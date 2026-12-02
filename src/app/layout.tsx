import type { Metadata } from "next";
import { IBM_Plex_Mono, Outfit } from "next/font/google";

import { AutoRefresh, DemoBanner, SiteFooter, SiteHeader } from "../components/chrome";
import { loadBoard } from "../lib/dashboard/load";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex" });

export const metadata: Metadata = {
  title: "Tail Sentinel",
  description: "Solana new-pool scout. Watch, Caution, or Avoid. Every figure comes from a saved CoinGecko response.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const board = await loadBoard();
  return (
    <html lang="en">
      <body className={`${outfit.variable} ${plex.variable} antialiased`}>
        <AutoRefresh />
        {board.source === "demo" ? <DemoBanner /> : null}
        <SiteHeader />
        <main className="mx-auto min-h-[70vh] max-w-5xl px-4 py-8">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
