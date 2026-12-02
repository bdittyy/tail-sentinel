import { describe, expect, it } from "vitest";

import { parsePoolList, selectCandidates } from "./pools.js";

const fixture = {
  data: [
    {
      id: "solana_POOL1",
      type: "pool",
      attributes: {
        address: "POOL1",
        name: "AAA / SOL",
        reserve_in_usd: "12000.5",
        pool_created_at: "2026-12-02T20:00:00Z",
      },
      relationships: {
        base_token: { data: { id: "solana_MINTAAA", type: "token" } },
        quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
        dex: { data: { id: "raydium", type: "dex" } },
      },
    },
    {
      id: "solana_POOL2",
      type: "pool",
      attributes: { address: "POOL2", name: "AAA / USDC", reserve_in_usd: 50 },
      relationships: {
        base_token: { data: { id: "solana_MINTAAA", type: "token" } },
      },
    },
    {
      id: "solana_POOL3",
      type: "pool",
      attributes: { name: "No include" },
      relationships: {
        base_token: { data: { id: "solana_MINTBBB", type: "token" } },
      },
    },
  ],
  included: [
    {
      id: "solana_MINTAAA",
      type: "token",
      attributes: { address: "MINTAAA", symbol: "AAA", name: "Token A" },
    },
  ],
};

describe("parsePoolList", () => {
  it("reads base mints from included tokens and falls back to the relationship id", () => {
    const pools = parsePoolList(fixture);
    expect(pools).toHaveLength(3);
    expect(pools[0]).toMatchObject({
      poolAddress: "POOL1",
      poolName: "AAA / SOL",
      baseTokenAddress: "MINTAAA",
      baseTokenSymbol: "AAA",
      quoteTokenAddress: "So11111111111111111111111111111111111111112",
      reserveInUsd: "12000.5",
      dexId: "raydium",
      sourceIndex: 0,
    });
    expect(pools[1]?.reserveInUsd).toBe("50");
    expect(pools[2]).toMatchObject({
      poolAddress: "POOL3",
      baseTokenAddress: "MINTBBB",
      baseTokenSymbol: null,
    });
  });

  it("collapses duplicate base tokens and honors the cap", () => {
    const selected = selectCandidates(parsePoolList(fixture), 5);
    expect(selected.map((pool) => pool.baseTokenAddress)).toEqual(["MINTAAA", "MINTBBB"]);
    expect(selectCandidates(parsePoolList(fixture), 1)).toHaveLength(1);
  });

  it("rejects a payload that is not a pool list", () => {
    expect(() => parsePoolList({ status: { error_code: 401 } })).toThrow(/data\[\]/);
  });
});
