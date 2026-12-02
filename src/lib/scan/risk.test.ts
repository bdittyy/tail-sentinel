import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { readObserved, valueAtPath } from "./json-path.js";
import { templateMemo } from "./memo.js";
import { assessCandidate, type AssessInput, type EvidenceBody } from "./risk.js";
import { verifyMemo } from "./verify.js";

/**
 * solana-new-pool.json is the BONO pool from a live keyless new_pools response
 * fetched 2026-12-02T20:43Z, plus the included token and dex for that pool.
 * The other files are the example bodies published in the CoinGecko docs.
 * This environment has no Analyst key, so those four were not live captures.
 */
const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");
const load = (name: string) => JSON.parse(readFileSync(join(fixtureDir, name), "utf8")) as unknown;

const livePool = load("solana-new-pool.json");
const tokenInfo = load("token-info.example.json");
const holders = load("top-holders.example.json");
const trades = load("pool-trades.example.json");
const ohlcv = load("pool-ohlcv.example.json");

const NOW = Date.parse("2026-12-02T22:00:00.000Z");

function body(id: string, value: unknown): EvidenceBody {
  return { id, body: value };
}

function input(overrides: Partial<AssessInput> = {}): AssessInput {
  return {
    nowMs: NOW,
    poolIndex: 0,
    pool: body("pool-evidence", livePool),
    tokenInfo: null,
    topHolders: null,
    trades: null,
    ohlcv: null,
    ...overrides,
  };
}

describe("fixtures and citations", () => {
  it("reads the live pool and the documented token info paths", () => {
    expect(readObserved(livePool, "data[0].attributes.reserve_in_usd")).toBe("12532.1107");
    expect(readObserved(livePool, "data[0].attributes.transactions.h1.unique_traders")).toBe("67");
    expect(valueAtPath(tokenInfo, "data.attributes.mint_authority")).toBe("no");
    expect(valueAtPath(tokenInfo, "data.attributes.is_honeypot")).toBe("unknown");
    expect(valueAtPath(tokenInfo, "data.attributes.holders.distribution_percentage.11_20")).toBe("7.1417");
    expect(readObserved(holders, "data.attributes.holders[0].percentage")).toBe("31.0041");
  });

  it("grades the live pool as Caution when token security data is missing, and every cited value is in the body", () => {
    const assessed = assessCandidate(input());
    expect(assessed.verdict).toBe("Caution");
    expect(assessed.reasons.some((reason) => reason.code === "token_info_missing")).toBe(true);
    expect(assessed.snapshot.reserveInUsd).toBe("12532.1107");
    expect(assessed.snapshot.volumeH24Usd).toBe("3465.0950594829");
    expectNoSafe(assessed.reasons);
    for (const reason of assessed.reasons) {
      expect(reason.message).not.toMatch(/\d/);
      if (!reason.jsonPath || reason.observed === null) continue;
      expect(readObserved(livePool, reason.jsonPath)).toBe(reason.observed);
    }
  });

  it("uses the documented token info and keeps honeypot unknown unverifiable", () => {
    const assessed = assessCandidate(input({ tokenInfo: body("info-evidence", tokenInfo), topHolders: body("holders-evidence", holders) }));
    expect(assessed.verdict).toBe("Caution");
    expect(assessed.reasons.map((reason) => reason.code)).toContain("dev_holding_high");
    expect(assessed.reasons.map((reason) => reason.code)).toContain("honeypot_unverifiable");
    expect(assessed.reasons.map((reason) => reason.code)).not.toContain("honeypot");
    expect(assessed.reasons.map((reason) => reason.code)).not.toContain("mint_authority_enabled");
    const dev = assessed.reasons.find((reason) => reason.code === "dev_holding_high");
    expect(dev?.observed).toBe("10.72");
    expect(dev?.jsonPath).toBe("data.attributes.developer_holding_percentage");
  });
});

describe("rule branches", () => {
  it("avoids a token whose mint authority is still enabled", () => {
    const info = structuredClone(tokenInfo) as { data: { attributes: Record<string, unknown> } };
    info.data.attributes.mint_authority = "yes";
    info.data.attributes.developer_holding_percentage = "1";
    const assessed = assessCandidate(input({ tokenInfo: body("info", info) }));
    expect(assessed.verdict).toBe("Avoid");
    expect(assessed.reasons.some((reason) => reason.code === "mint_authority_enabled" && reason.observed === "yes")).toBe(true);
    expect(assessed.score).toBeLessThanOrEqual(60);
  });

  it("avoids a very thin reserve even before token info exists", () => {
    const assessed = assessCandidate(input({ pool: body("pool", calmPool({ reserve_in_usd: "100" })) }));
    expect(assessed.verdict).toBe("Avoid");
    expect(assessed.reasons.some((reason) => reason.code === "reserve_very_thin")).toBe(true);
  });

  it("returns Watch when the checked fields are clear and labels honeypot as unverifiable", () => {
    const info = calmInfo();
    const assessed = assessCandidate(
      input({
        pool: body("pool", calmPool()),
        tokenInfo: body("info", info),
        ohlcv: body("ohlcv", ohlcv),
        trades: body("trades", trades),
      }),
    );
    expect(assessed.verdict).toBe("Watch");
    expect(assessed.reasons.map((reason) => reason.level)).not.toContain("avoid");
    expect(assessed.reasons.map((reason) => reason.level)).not.toContain("caution");
    expect(assessed.reasons.some((reason) => reason.code === "honeypot_unverifiable")).toBe(true);
    expect(assessed.score).toBeGreaterThanOrEqual(90);
    expect(assessed.score).toBeLessThanOrEqual(100);

    const raw = new Map<string, string>([
      ["pool", JSON.stringify(calmPool())],
      ["info", JSON.stringify(info)],
      ["ohlcv", JSON.stringify(ohlcv)],
      ["trades", JSON.stringify(trades)],
    ]);
    const verified = verifyMemo(templateMemo({ verdict: assessed.verdict, reasons: assessed.reasons, facts: assessed.facts }), assessed.verdict, (id) => raw.get(id) ?? null);
    expect(verified.stats.dropped).toBe(0);
    expect(verified.publishedText).toContain("Verdict: Watch.");
    expect(verified.publishedText.toLowerCase()).not.toContain("safe");
    expect(verified.publishedText).toContain("Not financial advice");
  });

  it("cautions when the candle window drops by half on a thin book", () => {
    const candles = structuredClone(ohlcv) as { data: { attributes: { ohlcv_list: number[][] } } };
    candles.data.attributes.ohlcv_list[0][4] = 0.2;
    candles.data.attributes.ohlcv_list[1][4] = 1;
    const assessed = assessCandidate(
      input({
        pool: body("pool", calmPool({ reserve_in_usd: "15000" })),
        tokenInfo: body("info", calmInfo()),
        ohlcv: body("ohlcv", candles),
      }),
    );
    expect(assessed.reasons.some((reason) => reason.code === "ohlcv_drop")).toBe(true);
    expect(assessed.verdict).toBe("Caution");
  });
});

function calmPool(overrides: Record<string, unknown> = {}): unknown {
  return {
    data: [
      {
        type: "pool",
        attributes: {
          address: "POOL",
          name: "AAA / SOL",
          pool_created_at: "2026-12-01T12:00:00Z",
          reserve_in_usd: "50000",
          base_token_price_usd: "0.02",
          fdv_usd: "200000",
          volume_usd: { h24: "10000" },
          price_change_percentage: { m5: "1", h1: "2" },
          transactions: { h1: { buys: 20, sells: 18, buyers: 15, sellers: 14, unique_traders: 40 } },
          ...overrides,
        },
        relationships: { base_token: { data: { id: "solana_MINT", type: "token" } } },
      },
    ],
  };
}

function calmInfo(): unknown {
  const info = structuredClone(tokenInfo) as { data: { attributes: Record<string, unknown> } };
  const attributes = info.data.attributes;
  attributes.developer_holding_percentage = "1";
  attributes.gt_score = 80;
  attributes.mint_authority = "no";
  attributes.freeze_authority = "no";
  attributes.is_honeypot = "unknown";
  attributes.is_nsfw = false;
  attributes.holders = { count: 1000, distribution_percentage: { top_10: "10" } };
  attributes.launchpad_details = { completed: true, graduation_percentage: 100 };
  return info;
}

function expectNoSafe(reasons: { message: string }[]): void {
  for (const reason of reasons) expect(reason.message.toLowerCase()).not.toContain("safe");
}
