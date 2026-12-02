import type { Reason } from "../scan/risk";

/**
 * CoinGecko price versus Jupiter price.
 * A gap wider than 5% is a Caution reason. The percent stays in this file.
 * The reason sentence has no digits, so the memo verifier can keep it.
 */

export const DIVERGENCE_CAUTION_PCT = 5;

export function divergencePercent(coingeckoUsd: number, jupiterUsd: number): number | null {
  if (!Number.isFinite(coingeckoUsd) || !Number.isFinite(jupiterUsd) || coingeckoUsd === 0) return null;
  return ((jupiterUsd - coingeckoUsd) / Math.abs(coingeckoUsd)) * 100;
}

export function divergenceExceedsThreshold(pct: number | null): boolean {
  return pct != null && Math.abs(pct) > DIVERGENCE_CAUTION_PCT;
}

export function formatDivergence(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return "—";
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

/**
 * The usdPrice digits Jupiter sent for this mint, copied from the raw JSON.
 * Null when Jupiter has no price for the mint.
 */
export function rawUsdPrice(rawText: string, mint: string): string | null {
  const keyAt = rawText.indexOf(`"${mint}"`);
  if (keyAt < 0) return null;
  const slice = rawText.slice(keyAt, keyAt + 500);
  const match = slice.match(/"usdPrice"\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
  return match?.[1] ?? null;
}

export function jupiterUsd(body: unknown, mint: string): number | null {
  if (!body || typeof body !== "object") return null;
  const row = (body as Record<string, unknown>)[mint];
  if (!row || typeof row !== "object") return null;
  const price = (row as { usdPrice?: unknown }).usdPrice;
  return typeof price === "number" && Number.isFinite(price) ? price : null;
}

export function priceDivergenceReason(input: {
  coingeckoUsd: number | null;
  jupiterUsd: number | null;
  evidenceId: string;
  jsonPath: string;
  observed: string;
}): Reason | null {
  if (input.coingeckoUsd == null || input.jupiterUsd == null) return null;
  const pct = divergencePercent(input.coingeckoUsd, input.jupiterUsd);
  if (!divergenceExceedsThreshold(pct)) return null;
  const message = "CoinGecko and Jupiter prices diverge.";
  if (/\d/.test(message)) {
    throw new Error("A divergence reason must not contain a digit.");
  }
  return {
    code: "price_divergence",
    level: "caution",
    message,
    evidenceId: input.evidenceId,
    jsonPath: input.jsonPath,
    observed: input.observed,
  };
}
