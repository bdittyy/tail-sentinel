export type CoinGeckoTier = "keyless" | "demo" | "pro";

/**
 * What this process is allowed to call.
 *
 * Pro here means an Analyst-or-above key in COINGECKO_PRO_API_KEY
 * (the hackathon key is Analyst). Megafilter and top holders are
 * documented as Analyst, Lite, Pro, and Enterprise only.
 *
 * Token info is not Analyst-only, but a live keyless call returns
 * 401 "Requests without API key are not allowed for this endpoint."
 * Demo and Pro keys are therefore required before we call it.
 * A 401/403 from the API still degrades the run if that assumption is wrong.
 */
export interface Capabilities {
  tier: CoinGeckoTier;
  /** Token info. A live keyless call returns 401. */
  tokenInfo: boolean;
  /** Megafilter. Analyst plan and above. */
  megafilter: boolean;
  /** Top holders. Analyst plan and above, and the data is in beta. */
  topHolders: boolean;
  /** Pool trades. A live keyless call returns 401. `per_page` is Analyst-only, so it is not sent. */
  trades: boolean;
  /** Pool OHLCV. A live keyless call returns 401. */
  ohlcv: boolean;
}

export function capabilitiesForTier(tier: CoinGeckoTier): Capabilities {
  const keyed = tier === "demo" || tier === "pro";
  return {
    tier,
    tokenInfo: keyed,
    megafilter: tier === "pro",
    topHolders: tier === "pro",
    trades: keyed,
    ohlcv: keyed,
  };
}

/** Minimum gap between HTTP calls when COINGECKO_MIN_INTERVAL_MS is unset. */
export function defaultMinIntervalMs(tier: CoinGeckoTier): number {
  switch (tier) {
    case "keyless":
      // Public keyless capacity is about 5-15 calls/minute and is shared.
      return 8_000;
    case "demo":
      // Demo is commonly 30 calls/minute. Stay a little under that.
      return 2_100;
    case "pro":
      // Analyst hackathon access is 500 requests/minute.
      return 150;
  }
}
