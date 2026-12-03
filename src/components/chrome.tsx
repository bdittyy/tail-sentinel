"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

const tones = {
  Watch: "bg-sage/15 text-sage ring-sage/45",
  Caution: "bg-honey/15 text-honey ring-honey/50",
  Avoid: "bg-avoid/15 text-avoid ring-avoid/50",
} as const;

export function VerdictBadge({ verdict }: { verdict: string }) {
  const tone = verdict === "Watch" || verdict === "Caution" || verdict === "Avoid" ? tones[verdict] : "bg-surface-2 text-muted ring-line";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide ring-1 ${tone}`}>
      {verdict}
    </span>
  );
}

export function DemoBanner() {
  return (
    <p className="border-b border-honey/30 bg-honey/10 px-4 py-2 text-center text-sm text-cream">
      Demo data. No Turso database is configured, so this is a saved scan snapshot, not the live ledger.
    </p>
  );
}

const links = [
  { href: "/", label: "Feed" },
  { href: "/wallet", label: "Wallet" },
  { href: "/track-record", label: "Track" },
  { href: "/about", label: "About" },
];

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink/95">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-honey text-sm font-bold text-ink shadow-[0_8px_20px_-12px_rgba(232,168,92,0.9)] transition duration-200 group-hover:bg-[#f0b56d]">
            TS
          </span>
          <span>
            <span className="block font-display text-sm font-semibold tracking-tight text-cream">Tail Sentinel</span>
            <span className="block text-xs text-muted">Solana new-pool scout</span>
          </span>
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          {links.map((link) => {
            const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-full px-3 py-1.5 transition duration-200 ${active ? "bg-honey text-ink" : "text-muted hover:bg-surface hover:text-cream"}`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <a className="text-cream underline decoration-honey/40 underline-offset-4 transition hover:text-honey" href="https://www.coingecko.com/en/api">
          Data by CoinGecko API
        </a>
        <p>Not financial advice. Tail Sentinel never trades.</p>
      </div>
    </footer>
  );
}

export function Attribution() {
  return (
    <p className="text-xs text-muted">
      <a className="text-cream underline decoration-honey/40 underline-offset-4 transition hover:text-honey" href="https://www.coingecko.com/en/api">
        Data by CoinGecko API
      </a>
    </p>
  );
}
