import Link from "next/link";

import { Attribution, VerdictBadge } from "../../components/chrome";
import { TimeLabel } from "../../components/display-text";
import { formatPctChange } from "../../lib/dashboard/format";
import { loadBoard } from "../../lib/dashboard/load";
import { summarizeGrades } from "../../lib/telegram/format";

export default async function TrackRecordPage() {
  const board = await loadBoard();
  const verdicts = new Map(board.calls.map((call) => [call.id, call.verdict]));
  const summary = summarizeGrades(board.grades, verdicts);
  const callsById = new Map(board.calls.map((call) => [call.id, call]));
  const empty = board.grades.length === 0;

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-cream sm:text-4xl">Track record</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Avoid and Caution count as correct when price or liquidity later fell by at least 50%. Watch counts as correct when liquidity did not fall by 50%. Unavailable checks are shown and left out of the rate.
          </p>
        </div>
        <Attribution />
      </div>

      {empty ? (
        <p className="panel mt-8 px-5 py-10 text-sm text-muted">
          No calls have been graded yet. Grades appear after 1 hour, 6 hours, and 24 hours, and only from a later CoinGecko response stored in the ledger.
        </p>
      ) : (
        <>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {summary.map((row) => {
              const judged = row.correct + row.incorrect;
              return (
                <li key={row.label} className="panel px-4 py-4">
                  <p className="kicker">{row.label}</p>
                  <p className="mt-2 text-lg font-semibold text-cream">
                    {judged === 0 ? "No judged grades yet" : <span className="metric">{`${row.correct}/${judged} correct`}</span>}
                  </p>
                  <p className="text-xs text-muted">{row.unavailable} unavailable</p>
                </li>
              );
            })}
          </ul>

          <div className="panel mt-8 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="bg-surface-2 text-xs text-faint">
                <tr>
                  <th className="px-3 py-2 font-medium">Token</th>
                  <th className="px-3 py-2 font-medium">Verdict</th>
                  <th className="px-3 py-2 font-medium">Horizon</th>
                  <th className="px-3 py-2 font-medium">Outcome</th>
                  <th className="px-3 py-2 font-medium">Price</th>
                  <th className="px-3 py-2 font-medium">Liquidity</th>
                  <th className="px-3 py-2 font-medium">Graded</th>
                </tr>
              </thead>
              <tbody>
                {board.grades.map((grade) => {
                  const call = callsById.get(grade.callId);
                  return (
                    <tr key={`${grade.callId}-${grade.horizon}`} className="border-t border-line">
                      <td className="px-3 py-2">
                        <Link href={`/call/${grade.callId}`} className="text-cream underline decoration-honey/40 underline-offset-4 transition hover:text-honey">
                          {call?.baseTokenSymbol ?? grade.callId.slice(0, 8)}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{call ? <VerdictBadge verdict={call.verdict} /> : "—"}</td>
                      <td className="px-3 py-2">{grade.horizon}</td>
                      <td className="px-3 py-2">{grade.outcome}</td>
                      <td className="metric px-3 py-2">{formatPctChange(grade.pctChangePrice)}</td>
                      <td className="metric px-3 py-2">{formatPctChange(grade.pctChangeLiquidity)}</td>
                      <td className="px-3 py-2">
                        <TimeLabel iso={grade.gradedAt} now={Date.now()} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
