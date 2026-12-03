import type { StoredCall } from "../ledger/ledger";
import type { StoredGrade } from "../grade/types";
import { formatUsd } from "../dashboard/format";

export interface HitSummary {
  label: string;
  correct: number;
  incorrect: number;
  unavailable: number;
}

export const SITE_URL = "https://tail-sentinel.vercel.app";

const FOOTER = "Not financial advice. Tail Sentinel never trades.\nData by CoinGecko API";

export function callPageUrl(id: string): string {
  return `${SITE_URL}/call/${id}`;
}

function withFooter(text: string): string {
  return `${text}\n${FOOTER}`;
}

export function parseCommand(text: string): { name: string; arg: string } | null {
  const match = text.trim().match(/^\/([A-Za-z0-9_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/);
  if (!match) return null;
  return { name: match[1]!.toLowerCase(), arg: (match[2] ?? "").trim() };
}

export function formatLatest(calls: StoredCall[]): string {
  const latest = calls.slice(0, 5);
  if (latest.length === 0) return withFooter("No calls in the ledger yet.");
  const lines = latest.map((call) => {
    const name = call.baseTokenSymbol ?? call.poolName ?? "Unknown";
    return `${name} · ${call.verdict} · score ${call.score} · liquidity ${formatUsd(call.reserveInUsd)}\n${callPageUrl(call.id)}`;
  });
  return withFooter(["Latest calls", ...lines].join("\n"));
}

export function formatCallLookup(matches: StoredCall[]): string {
  if (matches.length === 0) return withFooter("No call matched that symbol or address.");
  const body = matches
    .slice(0, 3)
    .map((call) => {
      const name = call.baseTokenSymbol ?? "Unknown";
      return [
        `${name} · ${call.verdict} · score ${call.score}`,
        call.poolName ?? "Unnamed pool",
        `Liquidity ${formatUsd(call.reserveInUsd)} · 24h volume ${formatUsd(call.volumeH24Usd)}`,
        callPageUrl(call.id),
        call.memoText.replace(/\s+/g, " ").slice(0, 280),
      ].join("\n");
    })
    .join("\n\n");
  return withFooter(body);
}

export function formatTrack(rows: HitSummary[]): string {
  if (rows.every((row) => row.correct + row.incorrect + row.unavailable === 0)) {
    return withFooter("No calls have been graded yet. Grades appear after 1 hour, 6 hours, and 24 hours.");
  }
  const lines = rows.map((row) => {
    const judged = row.correct + row.incorrect;
    const rate = judged === 0 ? "not enough judged grades" : `${row.correct}/${judged} correct`;
    return `${row.label}: ${rate} (${row.unavailable} unavailable)`;
  });
  return withFooter(["Track record", ...lines].join("\n"));
}

/** Welcome for /start, /help, and /about. */
export function formatAbout(): string {
  return withFooter(
    [
      "Tail Sentinel is an autonomous Solana new-pool scout.",
      "Verdicts are only Watch, Caution, or Avoid. It never trades.",
      "Commands: /latest, /call <symbol or address>, /track, /about, /help.",
      SITE_URL,
    ].join("\n"),
  );
}

export function formatUsage(unknown = false): string {
  const lead = unknown
    ? "Unknown command. Send /latest, /call <symbol or address>, /track, or /about."
    : "Send /latest, /call <symbol or address>, /track, or /about.";
  return withFooter(lead);
}

export function formatCallPush(call: StoredCall): string {
  const name = call.baseTokenSymbol ?? "Unknown";
  return withFooter(
    [
      `New call: ${name} · ${call.verdict} · score ${call.score}`,
      call.poolName ?? "Unnamed pool",
      `Liquidity ${formatUsd(call.reserveInUsd)}`,
      callPageUrl(call.id),
    ].join("\n"),
  );
}

export function findCalls(calls: StoredCall[], query: string): StoredCall[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return calls.filter((call) => {
    const symbol = call.baseTokenSymbol?.toLowerCase() ?? "";
    return (
      symbol === needle ||
      call.poolAddress.toLowerCase() === needle ||
      call.baseTokenAddress.toLowerCase() === needle
    );
  });
}

export function summarizeGrades(
  grades: StoredGrade[],
  verdictByCall: Map<string, string>,
): HitSummary[] {
  const groups: Array<{ label: string; match: (grade: StoredGrade) => boolean }> = [
    { label: "All", match: () => true },
    { label: "Watch", match: (grade) => verdictByCall.get(grade.callId) === "Watch" },
    { label: "Caution", match: (grade) => verdictByCall.get(grade.callId) === "Caution" },
    { label: "Avoid", match: (grade) => verdictByCall.get(grade.callId) === "Avoid" },
    { label: "1h", match: (grade) => grade.horizon === "1h" },
    { label: "6h", match: (grade) => grade.horizon === "6h" },
    { label: "24h", match: (grade) => grade.horizon === "24h" },
  ];
  return groups.map((group) => countGroup(group.label, grades.filter(group.match)));
}

function countGroup(label: string, grades: StoredGrade[]): HitSummary {
  return {
    label,
    correct: grades.filter((grade) => grade.outcome === "correct").length,
    incorrect: grades.filter((grade) => grade.outcome === "incorrect").length,
    unavailable: grades.filter((grade) => grade.outcome === "unavailable").length,
  };
}
