"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
  Watch: "bg-emerald-400/15 text-emerald-200 ring-emerald-300/40",
  Caution: "bg-amber-400/15 text-amber-100 ring-amber-300/40",
  Avoid: "bg-rose-500/15 text-rose-100 ring-rose-300/40",
} as const;

export function VerdictBadge({ verdict }: { verdict: string }) {
  const tone = verdict === "Watch" || verdict === "Caution" || verdict === "Avoid" ? tones[verdict] : "bg-slate-400/15 text-slate-200 ring-white/15";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide ring-1 ${tone}`}>
      {verdict}
    </span>
  );
}

export function DemoBanner() {
  return (
    <p className="border-b border-amber-300/30 bg-amber-400/10 px-4 py-2 text-center text-sm text-amber-100">
      Demo data. No Turso database is configured, so this is a saved scan snapshot, not the live ledger.
    </p>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b border-white/10">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
        <Link href="/" className="group flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-400/15 text-sm font-bold text-emerald-200 ring-1 ring-emerald-300/30">
            TS
          </span>
          <span>
            <span className="block text-sm font-semibold tracking-tight">Tail Sentinel</span>
            <span className="block text-xs text-slate-400">Solana new-pool scout</span>
          </span>
        </Link>
        <nav className="flex items-center gap-4 text-sm text-slate-300">
          <Link href="/" className="hover:text-white">
            Feed
          </Link>
          <Link href="/wallet" className="hover:text-white">
            Wallet
          </Link>
          <Link href="/track-record" className="hover:text-white">
            Track
          </Link>
          <Link href="/about" className="hover:text-white">
            About
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-white/10">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-6 text-sm text-slate-400 sm:flex-row sm:items-center sm:justify-between">
        <a className="underline decoration-white/20 underline-offset-4 hover:text-white" href="https://www.coingecko.com/en/api">
          Data by CoinGecko API
        </a>
        <p>Not financial advice. Tail Sentinel never trades.</p>
      </div>
    </footer>
  );
}

export function Attribution() {
  return (
    <p className="text-xs text-slate-500">
      <a className="underline decoration-white/20 underline-offset-4 hover:text-slate-300" href="https://www.coingecko.com/en/api">
        Data by CoinGecko API
      </a>
    </p>
  );
}
