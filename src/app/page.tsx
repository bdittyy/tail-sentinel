import Link from "next/link";

import { Attribution, VerdictBadge } from "../components/chrome";
import { formatAge, formatScore, formatUsd, formatWhen } from "../lib/dashboard/format";
import { loadBoard } from "../lib/dashboard/load";
import { evidenceFor, memoPreview, poolCreatedAt } from "../lib/dashboard/present";
import { emptyVerdictMessage } from "../lib/dashboard/snapshot";

const filters = ["All", "Watch", "Caution", "Avoid"] as const;

export default async function FeedPage({ searchParams }: { searchParams: Promise<{ verdict?: string }> }) {
  const query = await searchParams;
  const selected = filters.find((item) => item !== "All" && item === query.verdict) ?? "All";
  const board = await loadBoard();
  const now = Date.now();
  const lastScan = board.calls[0]?.scannedAt ?? null;
  const visible = selected === "All" ? board.calls : board.calls.filter((call) => call.verdict === selected);

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">New Solana pools</h1>
          <p className="mt-1 text-sm text-slate-400">
            Last scan {formatWhen(lastScan)}. This page refreshes every 60 seconds.
          </p>
        </div>
        <Attribution />
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {filters.map((filter) => {
          const href = filter === "All" ? "/" : `/?verdict=${filter}`;
          const active = filter === selected;
          return (
            <Link
              key={filter}
              href={href}
              className={`rounded-full px-3 py-1.5 text-sm ring-1 ${active ? "bg-white text-slate-950 ring-white" : "text-slate-300 ring-white/15 hover:bg-white/5"}`}
            >
              {filter}
            </Link>
          );
        })}
      </div>

      <ul className="mt-6 space-y-3">
        {visible.length === 0 ? (
          <li className="rounded-2xl border border-white/10 bg-white/5 px-4 py-8 text-sm text-slate-400">
            {selected === "All" ? "No calls in this snapshot." : emptyVerdictMessage(selected)}
          </li>
        ) : (
          visible.map((call) => {
            const records = evidenceFor(call, board.evidenceById);
            const age = formatAge(poolCreatedAt(records, call.poolAddress), now);
            return (
              <li key={call.id}>
                <Link
                  href={`/call/${call.id}`}
                  className="block rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition hover:border-white/25 hover:bg-white/[0.07]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold">{call.baseTokenSymbol ?? "Unknown"}</h2>
                        <VerdictBadge verdict={call.verdict} />
                      </div>
                      <p className="text-sm text-slate-400">{call.poolName ?? "Unnamed pool"}</p>
                    </div>
                    <p className="text-right">
                      <span className="block text-2xl font-semibold tabular-nums">{formatScore(call.score)}</span>
                      <span className="text-xs text-slate-500">score</span>
                    </p>
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">Liquidity</dt>
                      <dd className="tabular-nums">{formatUsd(call.reserveInUsd)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">24h volume</dt>
                      <dd className="tabular-nums">{formatUsd(call.volumeH24Usd)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Pool age</dt>
                      <dd>{age}</dd>
                    </div>
                  </dl>
                  <p className="mt-3 line-clamp-2 text-sm text-slate-300">{memoPreview(call.memoText)}</p>
                </Link>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
