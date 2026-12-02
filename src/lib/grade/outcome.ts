/**
 * Outcome rules for a saved call.
 *
 * Avoid and Caution are correct when the measured price fell by at least 50%
 * or the measured liquidity fell by at least 50%.
 * Watch is correct when liquidity was measured and did not fall by 50% or more.
 * A horizon with no usable price and no usable liquidity is unavailable.
 * It is not counted as correct or incorrect.
 *
 * A missing series does not count as a drop. Avoid or Caution is incorrect
 * only when at least one series was measured and neither measured series fell
 * by 50%. Watch with no liquidity reading stays unavailable.
 */

export type GradeOutcome = "correct" | "incorrect" | "unavailable";
export type Horizon = "1h" | "6h" | "24h";

export const HORIZONS: Horizon[] = ["1h", "6h", "24h"];

const DROP = -50;

export function percentChange(original: string | null, current: string | null): number | null {
  if (original == null || current == null) return null;
  const before = Number(original);
  const after = Number(current);
  if (!Number.isFinite(before) || !Number.isFinite(after) || before === 0) return null;
  return ((after - before) / Math.abs(before)) * 100;
}

export function gradeOutcome(
  verdict: string,
  pctChangePrice: number | null,
  pctChangeLiquidity: number | null,
): GradeOutcome {
  const priceDown = pctChangePrice != null && pctChangePrice <= DROP;
  const liquidityDown = pctChangeLiquidity != null && pctChangeLiquidity <= DROP;

  if (verdict === "Watch") {
    if (pctChangeLiquidity == null) return "unavailable";
    return liquidityDown ? "incorrect" : "correct";
  }

  if (verdict === "Avoid" || verdict === "Caution") {
    if (pctChangePrice == null && pctChangeLiquidity == null) return "unavailable";
    return priceDown || liquidityDown ? "correct" : "incorrect";
  }

  return "unavailable";
}

export function dueHorizons(
  call: { gradeDue1h: string; gradeDue6h: string; gradeDue24h: string },
  nowIso: string,
  alreadyGraded: Iterable<string>,
): Horizon[] {
  const done = new Set(alreadyGraded);
  const due: Horizon[] = [];
  if (call.gradeDue1h <= nowIso && !done.has("1h")) due.push("1h");
  if (call.gradeDue6h <= nowIso && !done.has("6h")) due.push("6h");
  if (call.gradeDue24h <= nowIso && !done.has("24h")) due.push("24h");
  return due;
}
