import { describe, expect, it } from "vitest";

import {
  divergenceExceedsThreshold,
  divergencePercent,
  formatDivergence,
  priceDivergenceReason,
  rawUsdPrice,
} from "./divergence";

const MINT = "So11111111111111111111111111111111111111112";

describe("price divergence", () => {
  it("flags a gap wider than 5 percent and leaves an exact 5 percent alone", () => {
    expect(divergencePercent(100, 106)).toBeCloseTo(6);
    expect(divergenceExceedsThreshold(divergencePercent(100, 106))).toBe(true);
    expect(divergencePercent(100, 105)).toBeCloseTo(5);
    expect(divergenceExceedsThreshold(divergencePercent(100, 105))).toBe(false);
    expect(divergenceExceedsThreshold(divergencePercent(100, 94.9))).toBe(true);
    expect(divergenceExceedsThreshold(divergencePercent(100, 96))).toBe(false);
  });

  it("returns no percent when a price is missing or the CoinGecko price is zero", () => {
    expect(divergencePercent(100, Number.NaN)).toBeNull();
    expect(divergencePercent(0, 1)).toBeNull();
    expect(divergenceExceedsThreshold(null)).toBe(false);
    expect(formatDivergence(null)).toBe("—");
    expect(formatDivergence(6.04)).toBe("+6.0%");
    expect(formatDivergence(-6.04)).toBe("-6.0%");
  });

  it("builds a Caution reason with no digits, and skips a token Jupiter does not price", () => {
    const raw = `{"${MINT}":{"usdPrice":106.5,"decimals":9}}`;
    const observed = rawUsdPrice(raw, MINT);
    expect(observed).toBe("106.5");
    expect(rawUsdPrice(raw, "missingmint")).toBeNull();
    expect(rawUsdPrice("{}", MINT)).toBeNull();

    const reason = priceDivergenceReason({
      coingeckoUsd: 100,
      jupiterUsd: 106.5,
      evidenceId: "ev",
      jsonPath: `${MINT}.usdPrice`,
      observed: observed ?? "",
    });
    expect(reason?.level).toBe("caution");
    expect(reason?.code).toBe("price_divergence");
    expect(reason?.message).toBe("CoinGecko and Jupiter prices diverge.");
    expect(reason?.message).not.toMatch(/\d/);
    expect(reason?.observed).toBe("106.5");

    expect(
      priceDivergenceReason({
        coingeckoUsd: 100,
        jupiterUsd: null,
        evidenceId: "ev",
        jsonPath: `${MINT}.usdPrice`,
        observed: "",
      }),
    ).toBeNull();
    expect(
      priceDivergenceReason({
        coingeckoUsd: null,
        jupiterUsd: 106.5,
        evidenceId: "ev",
        jsonPath: `${MINT}.usdPrice`,
        observed: "106.5",
      }),
    ).toBeNull();
    expect(
      priceDivergenceReason({
        coingeckoUsd: 100,
        jupiterUsd: 104,
        evidenceId: "ev",
        jsonPath: `${MINT}.usdPrice`,
        observed: "104",
      }),
    ).toBeNull();
  });
});
