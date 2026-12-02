import { valueAtPath } from "../scan/json-path";
import type { EvidenceRecord, StoredCall } from "../ledger/ledger";
import type { MemoClaim } from "../scan/verify";
import type { Reason } from "../scan/risk";

export interface OhlcvPoint {
  time: number;
  close: number;
}

export interface HolderLine {
  rank: number;
  label: string;
  percentage: string;
}

export interface Receipt {
  id: string;
  kind: "reason" | "claim";
  title: string;
  endpoint: string;
  fetchedAt: string;
  jsonPath: string | null;
  observed: string | null;
  snippet: string;
}

export interface VerificationView {
  claims: number;
  verified: number;
  dropped: number;
  numbersChecked: number;
  numbersUntraced: number;
  kept: MemoClaim[];
}

export function parseReasons(call: StoredCall): Reason[] {
  try {
    const parsed = JSON.parse(call.reasonsJson) as Reason[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function parseVerification(call: StoredCall): VerificationView {
  const empty: VerificationView = { claims: 0, verified: 0, dropped: 0, numbersChecked: 0, numbersUntraced: 0, kept: [] };
  try {
    const parsed = JSON.parse(call.verificationJson) as Partial<VerificationView>;
    return {
      claims: numberField(parsed.claims),
      verified: numberField(parsed.verified),
      dropped: numberField(parsed.dropped),
      numbersChecked: numberField(parsed.numbersChecked),
      numbersUntraced: numberField(parsed.numbersUntraced),
      kept: Array.isArray(parsed.kept) ? parsed.kept : [],
    };
  } catch {
    return empty;
  }
}

export function memoPreview(memo: string): string {
  const withoutPreface = memo.replace(
    /^Verdict: (Watch|Caution|Avoid)\. Not financial advice\. Tail Sentinel does not trade and does not vouch for the token\.\s*/,
    "",
  );
  const text = withoutPreface.replace(/\s+/g, " ").trim();
  if (text.length <= 180) return text;
  return `${text.slice(0, 177).trimEnd()}…`;
}

export function poolCreatedAt(records: EvidenceRecord[], poolAddress: string): string | null {
  for (const record of records) {
    const created = createdAtIn(record.bodyJson, poolAddress);
    if (created) return created;
  }
  return null;
}

export function ohlcvPoints(records: EvidenceRecord[]): OhlcvPoint[] {
  for (const record of records) {
    if (!record.endpoint.includes("/ohlcv/")) continue;
    try {
      const body = JSON.parse(record.bodyJson) as { data?: { attributes?: { ohlcv_list?: unknown } } };
      const list = body.data?.attributes?.ohlcv_list;
      if (!Array.isArray(list)) continue;
      const points: OhlcvPoint[] = [];
      for (const row of list) {
        if (!Array.isArray(row) || row.length < 5) continue;
        const time = Number(row[0]);
        const close = Number(row[4]);
        if (!Number.isFinite(time) || !Number.isFinite(close)) continue;
        points.push({ time, close });
      }
      points.sort((a, b) => a.time - b.time);
      if (points.length > 0) return points;
    } catch {
      // A bad evidence body is skipped. The page still renders.
    }
  }
  return [];
}

export function topHolders(records: EvidenceRecord[]): HolderLine[] {
  for (const record of records) {
    if (!record.endpoint.includes("/top_holders")) continue;
    try {
      const body = JSON.parse(record.bodyJson) as { data?: { attributes?: { holders?: unknown } } };
      const holders = body.data?.attributes?.holders;
      if (!Array.isArray(holders)) continue;
      return holders.slice(0, 5).map((holder, index) => {
        const row = holder && typeof holder === "object" ? (holder as Record<string, unknown>) : {};
        const label = typeof row.label === "string" && row.label.trim() ? row.label : "Unlabeled wallet";
        const percentage = row.percentage == null ? "" : String(row.percentage);
        const rank = Number(row.rank);
        return { rank: Number.isFinite(rank) ? rank : index + 1, label, percentage };
      });
    } catch {
      return [];
    }
  }
  return [];
}

export function gtScore(records: EvidenceRecord[]): string | null {
  for (const record of records) {
    if (!record.endpoint.endsWith("/info")) continue;
    try {
      const body = JSON.parse(record.bodyJson) as unknown;
      const score = valueAtPath(body, "data.attributes.gt_score");
      if (typeof score === "number" || typeof score === "string") return String(score);
    } catch {
      return null;
    }
  }
  return null;
}

export function evidenceFor(call: StoredCall, byId: Map<string, EvidenceRecord>): EvidenceRecord[] {
  let ids: string[] = [];
  try {
    const parsed = JSON.parse(call.evidenceIdsJson) as unknown;
    if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string");
  } catch {
    ids = [];
  }
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

export function receiptsFor(call: StoredCall, records: EvidenceRecord[]): Receipt[] {
  const byId = new Map(records.map((record) => [record.id, record]));
  const reasons = parseReasons(call);
  const verification = parseVerification(call);
  const items: Receipt[] = [];

  reasons.forEach((reason, index) => {
    const record = reason.evidenceId ? byId.get(reason.evidenceId) : undefined;
    items.push({
      id: `reason-${index}`,
      kind: "reason",
      title: reason.message,
      endpoint: record?.endpoint ?? "No evidence row",
      fetchedAt: record?.fetchedAt ?? "",
      jsonPath: reason.jsonPath,
      observed: reason.observed,
      snippet: record ? jsonSnippet(record.bodyJson, reason.jsonPath) : "",
    });
  });

  verification.kept.forEach((claim, index) => {
    const record = claim.evidenceId ? byId.get(claim.evidenceId) : undefined;
    items.push({
      id: `claim-${index}`,
      kind: "claim",
      title: claim.text,
      endpoint: record?.endpoint ?? "No evidence row",
      fetchedAt: record?.fetchedAt ?? "",
      jsonPath: claim.jsonPath,
      observed: claim.value,
      snippet: record ? jsonSnippet(record.bodyJson, claim.jsonPath) : "",
    });
  });

  return items;
}

export function jsonSnippet(bodyText: string, path: string | null): string {
  try {
    const parsed = JSON.parse(bodyText) as unknown;
    const value = path ? valueAtPath(parsed, path) : parsed;
    const shown = value === undefined ? parsed : value;
    const text = JSON.stringify(shown, null, 2);
    if (text.length <= 3500) return text;
    return `${text.slice(0, 3500)}\n…`;
  } catch {
    return bodyText.slice(0, 1500);
  }
}

export function geckoTerminalPoolUrl(poolAddress: string): string {
  return `https://www.geckoterminal.com/solana/pools/${encodeURIComponent(poolAddress)}`;
}

export function solscanTokenUrl(mint: string): string {
  return `https://solscan.io/token/${encodeURIComponent(mint)}`;
}

function createdAtIn(bodyText: string, poolAddress: string): string | null {
  try {
    const body = JSON.parse(bodyText) as { data?: unknown };
    const list = Array.isArray(body.data) ? body.data : body.data ? [body.data] : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const attributes = (item as { attributes?: Record<string, unknown> }).attributes;
      if (!attributes) continue;
      if (attributes.address === poolAddress && typeof attributes.pool_created_at === "string") {
        return attributes.pool_created_at;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function numberField(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
