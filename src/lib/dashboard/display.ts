/**
 * Render-time display only. Stored memos, the verifier, and the ledger stay exact.
 * Receipts keep the raw observed value.
 *
 * The risk score starts at 100 and falls when a rule trips
 * (avoid −40, caution −15, a missing critical check −10).
 * A higher score is better for the reader.
 * 70 and above is sage, 40–69 is amber, below 40 is muted red.
 */

export type ScoreTone = "good" | "mid" | "bad";

export function scoreTone(score: number): ScoreTone {
  if (!Number.isFinite(score) || score < 40) return "bad";
  if (score < 70) return "mid";
  return "good";
}

export function scoreClass(score: number): string {
  const tone = scoreTone(score);
  if (tone === "good") return "text-sage";
  if (tone === "bad") return "text-avoid";
  return "text-honey";
}

export function verdictAccentClass(verdict: string): string {
  if (verdict === "Watch") return "border-l-sage";
  if (verdict === "Avoid") return "border-l-avoid";
  return "border-l-honey";
}

export interface RelativeTime {
  label: string;
  title: string;
  iso: string;
}

export function relativeTime(iso: string | null | undefined, nowMs: number): RelativeTime | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const title = `${new Date(time).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "").replace(/Z$/, "")} UTC`;
  const minutes = Math.max(0, Math.floor((nowMs - time) / 60_000));
  let label = "just now";
  if (minutes >= 1 && minutes < 60) label = `${minutes}m ago`;
  else if (minutes >= 60 && minutes < 48 * 60) label = `${Math.floor(minutes / 60)}h ago`;
  else if (minutes >= 48 * 60) label = `${Math.floor(minutes / (60 * 24))}d ago`;
  return { label, title, iso: new Date(time).toISOString() };
}

export type DisplayPart =
  | { kind: "text"; value: string }
  | { kind: "time"; label: string; title: string; iso: string }
  | { kind: "number"; label: string; raw: string };

const TOKEN = /((?:\s(?:on|at)\s+)?)(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)|(?<![A-Za-z0-9.])(-?\d+\.\d{2,})(?![A-Za-z0-9])/g;

/**
 * ISO timestamps become relative labels. A decimal with more than one
 * fractional digit rounds to one decimal. A value under 1 that would
 * round to 0.0 keeps four significant digits so a token price is not shown as zero.
 */
export function displayParts(text: string, nowMs: number): DisplayPart[] {
  const parts: DisplayPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push({ kind: "text", value: text.slice(cursor, index) });
    const prefix = match[1] ?? "";
    const iso = match[2];
    const decimal = match[3];
    if (iso) {
      const when = relativeTime(iso, nowMs);
      if (!when) parts.push({ kind: "text", value: match[0] });
      else parts.push({ kind: "time", label: timeLabel(parts, prefix, when.label), title: when.title, iso: when.iso });
    } else if (decimal) {
      parts.push({ kind: "number", label: roundLongDecimal(decimal), raw: decimal });
    }
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push({ kind: "text", value: text.slice(cursor) });
  return parts;
}

/**
 * Drop a preceding "on" or "at", and a comma left in front of it.
 * "created very recently on {time}" becomes "created very recently (21h ago)".
 * "created at {time}" becomes "created 21h ago".
 */
function timeLabel(parts: DisplayPart[], prefix: string, label: string): string {
  const preposition = prefix.trim();
  if (preposition !== "on" && preposition !== "at") return label;
  const previous = parts[parts.length - 1];
  if (previous?.kind === "text") {
    previous.value = previous.value.replace(/,?\s*$/, "");
  }
  const stem = previous?.kind === "text" ? previous.value.trimEnd() : "";
  if (/recently$/i.test(stem)) return ` (${label})`;
  return ` ${label}`;
}

export function roundLongDecimal(raw: string): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  const rounded = value.toFixed(1);
  if (Math.abs(value) < 1 && (rounded === "0.0" || rounded === "-0.0")) {
    const compact = value.toPrecision(4);
    return compact.includes("e") ? compact : String(Number(compact));
  }
  return rounded;
}
