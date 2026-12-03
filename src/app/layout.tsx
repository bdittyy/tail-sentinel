import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";

import { AutoRefresh, DemoBanner, SiteFooter, SiteHeader } from "../components/chrome";
import { loadBoard } from "../lib/dashboard/load";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const space = Space_Grotesk({ subsets: ["latin"], variable: "--font-space" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  title: "Tail Sentinel",
  description: "Solana new-pool scout. Watch, Caution, or Avoid. Every figure comes from a saved CoinGecko response.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const board = await loadBoard();
  return (
    <html lang="en">
      <body className={`${inter.variable} ${space.variable} ${jetbrains.variable} antialiased`}>
        <AutoRefresh />
        {board.source === "demo" ? <DemoBanner /> : null}
        <SiteHeader />
        <main className="mx-auto min-h-[70vh] max-w-5xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
