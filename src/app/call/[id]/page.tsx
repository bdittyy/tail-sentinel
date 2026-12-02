import Link from "next/link";
import { notFound } from "next/navigation";

import { OhlcvChart } from "../../../components/chart";
import { Attribution, VerdictBadge } from "../../../components/chrome";
import { ReceiptsDrawer } from "../../../components/receipts";
import { formatAge, formatGt, formatPctChange, formatPercent, formatScore, formatUsd, formatWhen } from "../../../lib/dashboard/format";
import { formatDivergence } from "../../../lib/jupiter/divergence";
import { loadJupiterComparison } from "../../../lib/jupiter/price";
import { loadBoard } from "../../../lib/dashboard/load";
import {
  evidenceFor,
  geckoTerminalPoolUrl,
  gtScore,
  ohlcvPoints,
  parseReasons,
  parseVerification,
  poolCreatedAt,
  receiptsFor,
  solscanTokenUrl,
  topHolders,
} from "../../../lib/dashboard/present";

export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const board = await loadBoard();
  const call = board.calls.find((item) => item.id === id);
  if (!call) notFound();

  const records = evidenceFor(call, board.evidenceById);
  const priceCheck = await loadJupiterComparison({
    mint: call.baseTokenAddress,
    coingeckoPriceUsd: call.priceUsd,
    persist: board.source === "turso",
  });
  const reasons = parseReasons(call);
  const verification = parseVerification(call);
  const holders = topHolders(records);
  const candles = ohlcvPoints(records);
  const score = gtScore(records);
  const created = poolCreatedAt(records, call.poolAddress);
  const clean = verification.dropped === 0 && verification.numbersUntraced === 0;

  return (
    <article>
      <p className="text-sm text-slate-400">
        <Link href="/" className="hover:text-white">
          Feed
        </Link>
        <span className="px-2">/</span>
        <span>{call.baseTokenSymbol ?? "Token"}</span>
      </p>

      <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-semibold tracking-tight">{call.baseTokenSymbol ?? "Unknown token"}</h1>
            <VerdictBadge verdict={call.verdict} />
          </div>
          <p className="mt-1 text-slate-400">{call.poolName ?? "Unnamed pool"}</p>
          <p className="mt-1 text-xs text-slate-500">Graded {formatWhen(call.scannedAt)} · memo {call.memoSource}</p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-4xl font-semibold tabular-nums">{formatScore(call.score)}</p>
          <p className="text-xs text-slate-500">score out of 100</p>
        </div>
      </div>

      <div className={`mt-4 inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full px-3 py-1.5 text-xs ring-1 ${clean ? "bg-emerald-400/10 text-emerald-100 ring-emerald-300/30" : "bg-amber-400/10 text-amber-100 ring-amber-300/30"}`}>
        <span className="font-semibold">Grounded</span>
        <span>{verification.verified}/{verification.claims} claims verified</span>
        <span>{verification.dropped} dropped</span>
        <span>
          {verification.numbersChecked} {verification.numbersChecked === 1 ? "number" : "numbers"} checked
        </span>
        <span>{verification.numbersUntraced} untraced</span>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Price" value={formatUsd(call.priceUsd)} />
        <Stat label="Liquidity" value={formatUsd(call.reserveInUsd)} />
        <Stat label="24h volume" value={formatUsd(call.volumeH24Usd)} />
        <Stat label="Pool age" value={formatAge(created, Date.now())} />
      </dl>

      <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">CoinGecko vs Jupiter</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="CoinGecko at scan" value={formatUsd(priceCheck.coingeckoPriceUsd)} />
          <Stat label="Jupiter" value={priceCheck.jupiterPriceUsd ? formatUsd(priceCheck.jupiterPriceUsd) : "—"} />
          <Stat label="Divergence" value={formatDivergence(priceCheck.divergencePct)} />
        </dl>
        {priceCheck.flagged ? (
          <p className="mt-3 text-sm text-amber-100">Caution reason on new scans: CoinGecko and Jupiter prices diverge.</p>
        ) : null}
        <p className="mt-2 text-sm text-slate-400">{priceCheck.note}</p>
        <p className="mt-2 font-mono text-xs text-slate-500">
          Raw CoinGecko price {priceCheck.coingeckoPriceUsd ?? "—"}
          {priceCheck.jupiterPriceUsd ? ` · raw Jupiter price ${priceCheck.jupiterPriceUsd}` : ""}
          {priceCheck.fetchedAt ? ` · ${priceCheck.fetchedAt}` : ""}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Memo</h2>
        <p className="mt-2 whitespace-pre-wrap text-base leading-relaxed text-slate-100">{call.memoText}</p>
      </section>

      <section className="mt-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Reasons</h2>
          <ReceiptsDrawer receipts={receiptsFor(call, records)} />
        </div>
        <ul className="mt-3 space-y-2">
          {reasons.map((reason, index) => (
            <li key={`${reason.code}-${index}`} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Level level={reason.level} />
                <p className="text-sm text-slate-100">{reason.message}</p>
              </div>
              {reason.observed ? (
                <p className="mt-1 font-mono text-xs text-slate-400">
                  Raw value {reason.observed}
                  {reason.jsonPath ? <span className="text-slate-600"> · {reason.jsonPath}</span> : null}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Price path</h2>
        <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
          <OhlcvChart points={candles} />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Top holders</h2>
        {holders.length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">No top-holder response in the ledger. That endpoint is Analyst-only and in beta.</p>
        ) : (
          <div className="mt-3 overflow-hidden rounded-2xl border border-white/10">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/5 text-xs text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">Rank</th>
                  <th className="px-3 py-2 font-medium">Label</th>
                  <th className="px-3 py-2 font-medium">Share</th>
                </tr>
              </thead>
              <tbody>
                {holders.map((holder) => (
                  <tr key={holder.rank} className="border-t border-white/10">
                    <td className="px-3 py-2 tabular-nums">{holder.rank}</td>
                    <td className="px-3 py-2">{holder.label}</td>
                    <td className="px-3 py-2 tabular-nums">{formatPercent(holder.percentage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-white/10 px-3 py-2 text-xs text-slate-500">
              Holder data is in beta. Shares include pool and exchange wallets. GT score {formatGt(score)}.
            </p>
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Grades</h2>
        {board.grades.filter((grade) => grade.callId === call.id).length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">Not graded yet. Checks are due at 1 hour, 6 hours, and 24 hours.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {board.grades
              .filter((grade) => grade.callId === call.id)
              .map((grade) => {
                const evidence = grade.evidenceId ? board.evidenceById.get(grade.evidenceId) : undefined;
                return (
                  <li key={grade.horizon} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-sm">
                    <p className="font-medium">
                      {grade.horizon} · {grade.outcome}
                    </p>
                    <p className="mt-1 text-slate-300">
                      Price {formatPctChange(grade.pctChangePrice)} · liquidity {formatPctChange(grade.pctChangeLiquidity)}
                    </p>
                    <p className="mt-1 font-mono text-xs text-slate-500">
                      Raw price {grade.priceUsd ?? "—"} · raw liquidity {grade.reserveInUsd ?? "—"} · {formatWhen(grade.gradedAt)}
                    </p>
                    {evidence ? (
                      <p className="mt-1 font-mono text-xs text-slate-500">
                        {evidence.endpoint} · {evidence.fetchedAt}
                      </p>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        )}
      </section>

      <div className="mt-8 flex flex-wrap gap-3 text-sm">
        <a className="rounded-full bg-white/10 px-4 py-2 hover:bg-white/15" href={geckoTerminalPoolUrl(call.poolAddress)} target="_blank" rel="noreferrer">
          Pool on GeckoTerminal
        </a>
        <a className="rounded-full bg-white/10 px-4 py-2 hover:bg-white/15" href={solscanTokenUrl(call.baseTokenAddress)} target="_blank" rel="noreferrer">
          Token on Solscan
        </a>
      </div>
      <div className="mt-6">
        <Attribution />
      </div>
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 text-lg font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Level({ level }: { level: string }) {
  const tone =
    level === "avoid"
      ? "text-rose-200 bg-rose-500/15"
      : level === "caution"
        ? "text-amber-100 bg-amber-400/15"
        : "text-slate-300 bg-white/10";
  return <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${tone}`}>{level}</span>;
}
