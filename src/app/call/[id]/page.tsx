import Link from "next/link";
import { notFound } from "next/navigation";

import { OhlcvChart } from "../../../components/chart";
import { Attribution, VerdictBadge } from "../../../components/chrome";
import { ReceiptsDrawer } from "../../../components/receipts";
import { DisplayText, TimeLabel } from "../../../components/display-text";
import { scoreClass, verdictAccentClass } from "../../../lib/dashboard/display";
import { formatAge, formatGt, formatPctChange, formatPercent, formatScore, formatUsd } from "../../../lib/dashboard/format";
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
      <p className="text-sm text-muted">
        <Link href="/" className="transition hover:text-cream">
          Feed
        </Link>
        <span className="px-2">/</span>
        <span>{call.baseTokenSymbol ?? "Token"}</span>
      </p>

      <div className={`title-glow mt-3 flex flex-col gap-4 border-l-[3px] pl-4 sm:flex-row sm:items-start sm:justify-between ${verdictAccentClass(call.verdict)}`}>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-semibold tracking-tight text-cream sm:text-4xl">{call.baseTokenSymbol ?? "Unknown token"}</h1>
            <VerdictBadge verdict={call.verdict} />
          </div>
          <p className="font-display mt-1 text-sm">{call.poolName ?? "Unnamed pool"}</p>
          <p className="mt-1 text-xs text-faint">
            Graded <TimeLabel iso={call.scannedAt} now={Date.now()} /> · memo {call.memoSource}
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className={`metric text-4xl font-semibold ${scoreClass(call.score)}`}>{formatScore(call.score)}</p>
          <p className="text-xs text-faint">score out of 100</p>
        </div>
      </div>

      <div className={`mt-4 inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full px-3 py-1.5 text-xs ring-1 ${clean ? "bg-sage/10 text-sage ring-sage/30" : "bg-honey/10 text-honey ring-honey/35"}`}>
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

      <section className="panel mt-6 p-4 sm:p-5">
        <h2 className="kicker">CoinGecko vs Jupiter</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="CoinGecko at scan" value={formatUsd(priceCheck.coingeckoPriceUsd)} />
          <Stat label="Jupiter" value={priceCheck.jupiterPriceUsd ? formatUsd(priceCheck.jupiterPriceUsd) : "—"} />
          <Stat label="Divergence" value={formatDivergence(priceCheck.divergencePct)} />
        </dl>
        {priceCheck.flagged ? (
          <p className="mt-3 text-sm text-honey">Caution reason on new scans: CoinGecko and Jupiter prices diverge.</p>
        ) : null}
        <p className="mt-2 text-sm text-muted">{priceCheck.note}</p>
        <p className="mt-2 font-mono text-xs text-faint">
          Raw CoinGecko price {priceCheck.coingeckoPriceUsd ?? "—"}
          {priceCheck.jupiterPriceUsd ? ` · raw Jupiter price ${priceCheck.jupiterPriceUsd}` : ""}
          {priceCheck.fetchedAt ? ` · ${priceCheck.fetchedAt}` : ""}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="kicker">Memo</h2>
        <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed text-body">
          <DisplayText text={call.memoText} now={Date.now()} />
        </p>
      </section>

      <section className="mt-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="kicker">Reasons</h2>
          <ReceiptsDrawer receipts={receiptsFor(call, records)} />
        </div>
        <ul className="mt-3 space-y-2">
          {reasons.map((reason, index) => (
            <li key={`${reason.code}-${index}`} className="panel px-3 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Level level={reason.level} />
                <p className="text-sm text-cream">{reason.message}</p>
              </div>
              {reason.observed ? (
                <p className="mt-1 font-mono text-xs text-muted">
                  Raw value {reason.observed}
                  {reason.jsonPath ? <span className="text-faint"> · {reason.jsonPath}</span> : null}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="kicker">Price path</h2>
        <div className="panel mt-3 p-3 sm:p-4">
          <OhlcvChart points={candles} />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="kicker">Top holders</h2>
        {holders.length === 0 ? (
          <p className="panel mt-3 px-4 py-6 text-sm text-muted">No top-holder response in the ledger. That endpoint is Analyst-only and in beta.</p>
        ) : (
          <div className="panel mt-3 overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 text-xs text-faint">
                <tr>
                  <th className="px-3 py-2 font-medium">Rank</th>
                  <th className="px-3 py-2 font-medium">Label</th>
                  <th className="px-3 py-2 font-medium">Share</th>
                </tr>
              </thead>
              <tbody>
                {holders.map((holder) => (
                  <tr key={holder.rank} className="border-t border-line">
                    <td className="metric px-3 py-2">{holder.rank}</td>
                    <td className="px-3 py-2">{holder.label}</td>
                    <td className="metric px-3 py-2">{formatPercent(holder.percentage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-line px-3 py-2 text-xs text-faint">
              Holder data is in beta. Shares include pool and exchange wallets. GT score {formatGt(score)}.
            </p>
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="kicker">Grades</h2>
        {board.grades.filter((grade) => grade.callId === call.id).length === 0 ? (
          <p className="panel mt-3 px-4 py-6 text-sm text-muted">Not graded yet. Checks are due at 1 hour, 6 hours, and 24 hours.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {board.grades
              .filter((grade) => grade.callId === call.id)
              .map((grade) => {
                const evidence = grade.evidenceId ? board.evidenceById.get(grade.evidenceId) : undefined;
                return (
                  <li key={grade.horizon} className="panel px-3 py-3 text-sm">
                    <p className="font-medium text-cream">
                      {grade.horizon} · {grade.outcome}
                    </p>
                    <p className="mt-1 text-body">
                      Price <span className="metric">{formatPctChange(grade.pctChangePrice)}</span> · liquidity{" "}
                      <span className="metric">{formatPctChange(grade.pctChangeLiquidity)}</span>
                    </p>
                    <p className="mt-1 font-mono text-xs text-faint">
                      Raw price {grade.priceUsd ?? "—"} · raw liquidity {grade.reserveInUsd ?? "—"} ·{" "}
                      <TimeLabel iso={grade.gradedAt} now={Date.now()} />
                    </p>
                    {evidence ? (
                      <p className="mt-1 font-mono text-xs text-faint">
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
        <a className="btn btn-secondary" href={geckoTerminalPoolUrl(call.poolAddress)} target="_blank" rel="noreferrer">
          Pool on GeckoTerminal
        </a>
        <a className="btn btn-secondary" href={solscanTokenUrl(call.baseTokenAddress)} target="_blank" rel="noreferrer">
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
    <div className="panel px-3 py-3">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="metric mt-1 text-lg font-medium text-cream">{value}</dd>
    </div>
  );
}

function Level({ level }: { level: string }) {
  const tone =
    level === "avoid"
      ? "bg-avoid/15 text-avoid"
      : level === "caution"
        ? "bg-honey/15 text-honey"
        : "bg-surface-2 text-muted";
  return <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${tone}`}>{level}</span>;
}
