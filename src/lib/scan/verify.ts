import { valueAtPath } from "./json-path.js";
import type { Verdict } from "./risk.js";

/**
 * Checks a memo against the raw ledger bodies.
 * A claim survives only when its value sits at the cited path and every
 * standalone number in the sentence is that value or appears in the raw JSON.
 * Dropped sentences are not published. The verdict itself is never taken from the memo.
 */

export interface MemoClaim {
  text: string;
  evidenceId: string | null;
  jsonPath: string | null;
  /** Copied from the response. Compared to the value at jsonPath. */
  value: string | null;
}

export interface MemoDraft {
  source: "llm" | "template";
  claims: MemoClaim[];
}

export interface VerificationStats {
  claims: number;
  verified: number;
  dropped: number;
  numbersChecked: number;
  numbersUntraced: number;
}

export interface VerificationResult {
  publishedText: string;
  stats: VerificationStats;
  dropped: Array<{ text: string; reason: string }>;
}

const VERDICTS: Verdict[] = ["Watch", "Caution", "Avoid"];

export function verifyMemo(
  draft: MemoDraft,
  verdict: Verdict,
  getBody: (evidenceId: string) => string | null,
): VerificationResult {
  const kept: string[] = [];
  const dropped: Array<{ text: string; reason: string }> = [];
  let numbersChecked = 0;
  let numbersUntraced = 0;

  for (const claim of draft.claims) {
    const outcome = checkClaim(claim, verdict, getBody);
    numbersChecked += outcome.numbersChecked;
    numbersUntraced += outcome.numbersUntraced;
    if (outcome.ok) kept.push(claim.text.trim());
    else dropped.push({ text: claim.text, reason: outcome.reason });
  }

  const preface = `Verdict: ${verdict}. Not financial advice. Tail Sentinel does not trade and does not vouch for the token.`;
  const publishedText = [preface, ...kept.filter((text) => text.length > 0)].join(" ");

  return {
    publishedText,
    stats: {
      claims: draft.claims.length,
      verified: kept.length,
      dropped: dropped.length,
      numbersChecked,
      numbersUntraced,
    },
    dropped,
  };
}

export function valuesMatch(expected: unknown, claim: string): boolean {
  if (expected === null || expected === undefined) return false;
  const expectedText =
    typeof expected === "string"
      ? expected
      : typeof expected === "number" || typeof expected === "boolean"
        ? String(expected)
        : null;
  if (expectedText === null) return false;
  if (expectedText === claim) return true;
  const left = Number(expectedText);
  const right = Number(claim);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
  const scale = Math.max(1, Math.abs(left));
  return Math.abs(left - right) <= scale * 1e-4;
}

function checkClaim(
  claim: MemoClaim,
  verdict: Verdict,
  getBody: (evidenceId: string) => string | null,
): { ok: boolean; reason: string; numbersChecked: number; numbersUntraced: number } {
  const text = claim.text ?? "";
  const numbers = numbersIn(text);
  if (/\bsafe\b/i.test(text)) {
    return { ok: false, reason: "The sentence claims safety.", numbersChecked: numbers.length, numbersUntraced: numbers.length };
  }
  for (const other of VERDICTS) {
    if (other !== verdict && new RegExp(`\\b${other}\\b`).test(text)) {
      return { ok: false, reason: "The sentence names a different verdict.", numbersChecked: numbers.length, numbersUntraced: numbers.length };
    }
  }

  if (!claim.evidenceId) {
    if (numbers.length > 0) {
      return { ok: false, reason: "The sentence has a number and no evidence id.", numbersChecked: numbers.length, numbersUntraced: numbers.length };
    }
    return { ok: true, reason: "", numbersChecked: 0, numbersUntraced: 0 };
  }

  const raw = getBody(claim.evidenceId);
  if (raw === null) {
    return { ok: false, reason: "The evidence id is not in the ledger.", numbersChecked: numbers.length, numbersUntraced: numbers.length };
  }

  if (claim.jsonPath) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return { ok: false, reason: "The ledger body is not JSON.", numbersChecked: numbers.length, numbersUntraced: numbers.length };
    }
    const atPath = valueAtPath(parsed, claim.jsonPath);
    if (claim.value === null || !valuesMatch(atPath, claim.value)) {
      return { ok: false, reason: "The cited value is not at that path in the ledger.", numbersChecked: numbers.length, numbersUntraced: numbers.length };
    }
  } else if (claim.value !== null) {
    return { ok: false, reason: "A value was cited without a path.", numbersChecked: numbers.length, numbersUntraced: numbers.length };
  }

  let untraced = 0;
  for (const num of numbers) {
    const matchesClaim = claim.value !== null && valuesMatch(claim.value, num);
    if (!matchesClaim && !numberInRaw(num, raw)) untraced += 1;
  }
  if (untraced > 0) {
    return {
      ok: false,
      reason: "A number in the sentence is not in the cited response.",
      numbersChecked: numbers.length,
      numbersUntraced: untraced,
    };
  }
  return { ok: true, reason: "", numbersChecked: numbers.length, numbersUntraced: 0 };
}

/** Standalone numbers. Digits inside an address or a word are left alone. */
export function numbersIn(text: string): string[] {
  const matches = text.match(/(?<![A-Za-z0-9.])[-+]?\d[\d,]*(?:\.\d+)?(?![A-Za-z0-9])/g) ?? [];
  return matches.map((match) => match.replace(/,/g, "").replace(/^\+/, ""));
}

function numberInRaw(num: string, raw: string): boolean {
  const escaped = num.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/-/g, "\\-");
  return new RegExp(`(?<![\\d.])${escaped}(?![\\d])`).test(raw);
}
