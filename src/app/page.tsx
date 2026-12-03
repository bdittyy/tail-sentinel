import Link from "next/link";

import { Attribution, VerdictBadge } from "../components/chrome";
import { DisplayText, TimeLabel } from "../components/display-text";
import { formatAge, formatScore, formatUsd } from "../lib/dashboard/format";
import { scoreClass, verdictAccentClass } from "../lib/dashboard/display";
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
      <div className="title-glow flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-cream sm:text-4xl">New Solana pools</h1>
          <p className="mt-2 text-sm text-body">
            Last scan <TimeLabel iso={lastScan} now={now} />. This page refreshes every 60 seconds.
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
              className={`rounded-full px-3 py-1.5 text-sm ring-1 transition duration-200 ${active ? "bg-honey text-ink ring-honey" : "text-muted ring-line hover:bg-surface hover:text-cream"}`}
            >
              {filter}
            </Link>
          );
        })}
      </div>

      <ul className="mt-6 space-y-3">
        {visible.length === 0 ? (
          <li className="panel px-5 py-10 text-sm text-muted">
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
                  className={`panel block border-l-[3px] p-4 transition duration-200 hover:bg-surface-2 sm:p-5 ${verdictAccentClass(call.verdict)}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-cream">{call.baseTokenSymbol ?? "Unknown"}</h2>
                        <VerdictBadge verdict={call.verdict} />
                      </div>
                      <p className="font-display text-sm">{call.poolName ?? "Unnamed pool"}</p>
                    </div>
                    <p className="text-right">
                      <span className={`metric block text-2xl font-semibold ${scoreClass(call.score)}`}>{formatScore(call.score)}</span>
                      <span className="text-xs text-faint">score</span>
                    </p>
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <dt className="text-xs text-faint">Liquidity</dt>
                      <dd className="metric text-cream">{formatUsd(call.reserveInUsd)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-faint">24h volume</dt>
                      <dd className="metric text-cream">{formatUsd(call.volumeH24Usd)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-faint">Pool age</dt>
                      <dd className="metric text-cream">{age}</dd>
                    </div>
                  </dl>
                  <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-body">
                    <DisplayText text={memoPreview(call.memoText)} now={now} />
                  </p>
                </Link>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
