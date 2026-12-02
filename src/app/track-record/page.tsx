import Link from "next/link";

import { Attribution, VerdictBadge } from "../../components/chrome";
import { formatPctChange, formatWhen } from "../../lib/dashboard/format";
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
          <h1 className="text-3xl font-semibold tracking-tight">Track record</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Avoid and Caution count as correct when price or liquidity later fell by at least 50%. Watch counts as correct when liquidity did not fall by 50%. Unavailable checks are shown and left out of the rate.
          </p>
        </div>
        <Attribution />
      </div>

      {empty ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-white/5 px-4 py-8 text-sm text-slate-300">
          No calls have been graded yet. Grades appear after 1 hour, 6 hours, and 24 hours, and only from a later CoinGecko response stored in the ledger.
        </p>
      ) : (
        <>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {summary.map((row) => {
              const judged = row.correct + row.incorrect;
              return (
                <li key={row.label} className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
                  <p className="text-xs uppercase tracking-wide text-slate-500">{row.label}</p>
                  <p className="mt-1 text-lg font-semibold">{judged === 0 ? "No judged grades yet" : `${row.correct}/${judged} correct`}</p>
                  <p className="text-xs text-slate-400">{row.unavailable} unavailable</p>
                </li>
              );
            })}
          </ul>

          <div className="mt-8 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="bg-white/5 text-xs text-slate-400">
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
                    <tr key={`${grade.callId}-${grade.horizon}`} className="border-t border-white/10">
                      <td className="px-3 py-2">
                        <Link href={`/call/${grade.callId}`} className="underline decoration-white/20 underline-offset-4">
                          {call?.baseTokenSymbol ?? grade.callId.slice(0, 8)}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{call ? <VerdictBadge verdict={call.verdict} /> : "—"}</td>
                      <td className="px-3 py-2">{grade.horizon}</td>
                      <td className="px-3 py-2">{grade.outcome}</td>
                      <td className="px-3 py-2 tabular-nums">{formatPctChange(grade.pctChangePrice)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatPctChange(grade.pctChangeLiquidity)}</td>
                      <td className="px-3 py-2 text-slate-400">{formatWhen(grade.gradedAt)}</td>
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
