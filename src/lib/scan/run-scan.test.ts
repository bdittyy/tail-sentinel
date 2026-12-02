import { describe, expect, it } from "vitest";

import { capabilitiesForTier, type CoinGeckoTier } from "../coingecko/capabilities.js";
import { CoinGeckoRequestError, type CoinGeckoClient, type CoinGeckoResult, type QueryParams } from "../coingecko/client.js";
import type { EvidenceInput, EvidenceLedger, EvidenceRecord, StoredCall } from "../ledger/ledger.js";
import { MEGAFILTER_PATH, newPoolsPath, poolOhlcvPath, poolTradesPath, tokenInfoPath, topHoldersPath } from "../coingecko/paths.js";
import { GeminiConfigError } from "../gemini/narrator.js";
import { formatSummary, runScan } from "./run-scan.js";

function poolList(mint: string, pool: string) {
  return {
    data: [
      {
        id: `solana_${pool}`,
        type: "pool",
        attributes: { address: pool, name: "AAA / SOL", reserve_in_usd: "9000" },
        relationships: {
          base_token: { data: { id: `solana_${mint}`, type: "token" } },
        },
      },
    ],
    included: [
      {
        id: `solana_${mint}`,
        type: "token",
        attributes: { address: mint, symbol: "AAA" },
      },
    ],
  };
}

function result(endpoint: string, body: unknown, params: Record<string, string> = {}): CoinGeckoResult {
  return {
    endpoint,
    params,
    status: 200,
    url: `https://api.coingecko.com/api/v3${endpoint}`,
    rawText: JSON.stringify(body),
    body,
    fetchedAt: "2026-12-02T20:00:00.000Z",
    fromCache: false,
  };
}

function planGate(endpoint: string): CoinGeckoRequestError {
  const message = "Requests without API key are not allowed for this endpoint. Sign up for an API plan.";
  return new CoinGeckoRequestError(
    `CoinGecko request failed (401) ${endpoint}: ${message}`,
    401,
    endpoint,
    {},
    JSON.stringify({ status: { error_code: 401, error_message: message } }),
    "2026-12-02T20:00:00.000Z",
  );
}

function fakeClient(tier: CoinGeckoTier, respond: (endpoint: string) => CoinGeckoResult | CoinGeckoRequestError) {
  const calls: string[] = [];
  const client: CoinGeckoClient = {
    tier,
    capabilities: capabilitiesForTier(tier),
    async get(endpoint: string, _params?: QueryParams) {
      calls.push(endpoint);
      const outcome = respond(endpoint);
      if (outcome instanceof CoinGeckoRequestError) throw outcome;
      return outcome;
    },
  };
  return { client, calls };
}

function memoryLedger() {
  const rows: EvidenceInput[] = [];
  const byId = new Map<string, EvidenceRecord>();
  const calls: StoredCall[] = [];
  const ledger: EvidenceLedger = {
    async record(input) {
      rows.push(input);
      const record: EvidenceRecord = {
        id: String(rows.length),
        contentHash: "hash",
        endpoint: input.endpoint,
        params: input.params,
        fetchedAt: input.fetchedAt,
        httpStatus: input.httpStatus,
        bodyJson: input.bodyJson,
      };
      byId.set(record.id, record);
      return { inserted: true, record };
    },
    async getById(id) {
      return byId.get(id) ?? null;
    },
    async count() {
      return rows.length;
    },
    async saveCall(input) {
      calls.push(input);
      return { inserted: true };
    },
    async getCall(id) {
      return calls.find((call) => call.id === id) ?? null;
    },
    async countCalls() {
      return calls.length;
    },
    async listCallsAt(scannedAt: string) {
      return calls.filter((call) => call.scannedAt === scannedAt);
    },
    async latestEvidence() {
      return null;
    },
    close() {},
  };
  return { ledger, rows, calls };
}

describe("runScan", () => {
  it("on the keyless tier fetches new pools only and still records that response", async () => {
    const { client, calls } = fakeClient("keyless", (endpoint) => {
      if (endpoint === newPoolsPath("solana")) return result(endpoint, poolList("MINT1", "POOL1"));
      throw new Error(`unexpected call ${endpoint}`);
    });
    const saved = memoryLedger();
    const { ledger, rows } = saved;

    const summary = await runScan({
      client,
      ledger,
      network: "solana",
      maxCandidates: 5,
      ledgerPersistence: "local file",
      memoNote: "test",
      now: () => 0,
    });

    expect(calls).toEqual([newPoolsPath("solana")]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.bodyJson).toContain("MINT1");
    expect(summary.poolsFound).toBe(1);
    expect(summary.candidatesSelected).toBe(1);
    expect(summary.tokenInfoSkipped).toBe(1);
    expect(summary.tokenInfoOk).toBe(0);
    expect(summary.tradesSkipped).toBe(1);
    expect(summary.ohlcvSkipped).toBe(1);
    expect(summary.topHoldersFetched).toBe(0);
    expect(summary.megafilterNote).toMatch(/skipped/i);
    expect(summary.ledgerRowsWritten).toBe(1);
    expect(summary.callsWritten).toBe(1);
    expect(summary.verdictCaution).toBe(1);
    expect(summary.verdictWatch).toBe(0);
    expect(summary.memosTemplate).toBe(1);
    expect(summary.claimsDropped).toBe(0);
    expect(saved.calls[0]?.memoText.toLowerCase()).not.toContain("safe");
    expect(saved.calls[0]?.gradeDue1h).toBe("1970-01-01T01:00:00.000Z");
    expect(formatSummary(summary)).toContain("Data by CoinGecko API");
  });

  it("with a pro key uses megafilter candidates and requests token info plus top holders", async () => {
    const { client, calls } = fakeClient("pro", (endpoint) => {
      if (endpoint === newPoolsPath("solana")) return result(endpoint, poolList("FROM_NEW", "POOLNEW"));
      if (endpoint === MEGAFILTER_PATH) return result(endpoint, poolList("FROM_MEGA", "POOLMEGA"));
      if (endpoint === tokenInfoPath("solana", "FROM_MEGA")) return result(endpoint, { data: { id: "info" } });
      if (endpoint === topHoldersPath("solana", "FROM_MEGA")) return result(endpoint, { data: [] });
      if (endpoint === poolTradesPath("solana", "POOLMEGA")) return result(endpoint, { data: [] });
      if (endpoint === poolOhlcvPath("solana", "POOLMEGA")) return result(endpoint, { data: { attributes: { ohlcv_list: [] } } });
      throw new Error(`unexpected call ${endpoint}`);
    });
    const { ledger, rows } = memoryLedger();

    const summary = await runScan({
      client,
      ledger,
      network: "solana",
      maxCandidates: 5,
      ledgerPersistence: "turso",
      memoNote: "test",
      now: () => 1_000,
    });

    expect(calls).toEqual([
      newPoolsPath("solana"),
      MEGAFILTER_PATH,
      tokenInfoPath("solana", "FROM_MEGA"),
      topHoldersPath("solana", "FROM_MEGA"),
      poolTradesPath("solana", "POOLMEGA"),
      poolOhlcvPath("solana", "POOLMEGA"),
    ]);
    expect(summary.poolSource).toBe("megafilter");
    expect(summary.candidatesSelected).toBe(1);
    expect(summary.tokenInfoOk).toBe(1);
    expect(summary.topHoldersFetched).toBe(1);
    expect(summary.tradesFetched).toBe(1);
    expect(summary.ohlcvFetched).toBe(1);
    expect(summary.callsWritten).toBe(1);
    expect(rows).toHaveLength(6);
  });

  it("stops token info after a plan refusal and still finishes the scan", async () => {
    const mints = ["MINT1", "MINT2", "MINT3"];
    const { client, calls } = fakeClient("demo", (endpoint) => {
      if (endpoint === newPoolsPath("solana")) {
        return result(endpoint, {
          data: mints.map((mint, index) => ({
            id: `solana_POOL${index}`,
            type: "pool",
            attributes: { address: `POOL${index}`, name: "AAA / SOL" },
            relationships: { base_token: { data: { id: `solana_${mint}`, type: "token" } } },
          })),
          included: mints.map((mint) => ({
            id: `solana_${mint}`,
            type: "token",
            attributes: { address: mint, symbol: "AAA" },
          })),
        });
      }
      if (endpoint.endsWith("/info") || endpoint.endsWith("/trades") || endpoint.includes("/ohlcv/")) {
        throw planGate(endpoint);
      }
      throw new Error(`unexpected call ${endpoint}`);
    });
    const { ledger, rows } = memoryLedger();

    const summary = await runScan({
      client,
      ledger,
      network: "solana",
      maxCandidates: 5,
      ledgerPersistence: "local file",
      memoNote: "test",
      now: () => 0,
    });

    const infoCalls = calls.filter((endpoint) => endpoint.endsWith("/info"));
    expect(infoCalls).toHaveLength(1);
    expect(calls.filter((endpoint) => endpoint.endsWith("/trades"))).toHaveLength(1);
    expect(calls.filter((endpoint) => endpoint.includes("/ohlcv/"))).toHaveLength(1);
    expect(summary.poolsFound).toBe(3);
    expect(summary.tokenInfoFailed).toBe(1);
    expect(summary.tokenInfoSkipped).toBe(2);
    expect(summary.tokenInfoNote).toMatch(/refused/i);
    expect(summary.topHoldersFetched).toBe(0);
    expect(summary.callsWritten).toBe(3);
    expect(summary.verdictCaution).toBe(3);
    expect(rows.some((row) => row.httpStatus === 401)).toBe(true);
    expect(summary.ledgerRowsWritten).toBe(4);
  });

  it("refuses to grade a cached pool response that was not stored", async () => {
    const cached = result(newPoolsPath("solana"), poolList("MINT1", "POOL1"));
    cached.fromCache = true;
    const { client } = fakeClient("keyless", () => cached);
    const { ledger, rows } = memoryLedger();
    await expect(
      runScan({
        client,
        ledger,
        network: "solana",
        maxCandidates: 5,
        ledgerPersistence: "local file",
        memoNote: "test",
        now: () => 0,
      }),
    ).rejects.toThrow(/ledger/);
    expect(rows).toHaveLength(0);
  });

  it("stops the scan when Gemini says the model is not available", async () => {
    const { client } = fakeClient("keyless", (endpoint) => {
      if (endpoint === newPoolsPath("solana")) return result(endpoint, poolList("MINT1", "POOL1"));
      throw new Error(`unexpected call ${endpoint}`);
    });
    const { ledger, calls } = memoryLedger();
    await expect(
      runScan({
        client,
        ledger,
        network: "solana",
        maxCandidates: 1,
        ledgerPersistence: "ledger: turso",
        memoNote: "test",
        now: () => 0,
        writeMemo: async () => {
          throw new GeminiConfigError(
            'Gemini config error: model "gemini-2.5-flash" is not available (HTTP 404). Set GEMINI_MODEL to a current model such as gemini-3.5-flash-lite.',
          );
        },
      }),
    ).rejects.toThrow(/Gemini config error/);
    expect(calls).toHaveLength(0);
  });

  it("stores the Jupiter response and flags a price gap wider than 5 percent", async () => {
    const body = poolList("MINT1", "POOL1");
    (body.data[0]?.attributes as { base_token_price_usd?: string }).base_token_price_usd = "1.00";
    const { client } = fakeClient("keyless", (endpoint) => {
      if (endpoint === newPoolsPath("solana")) return result(endpoint, body);
      throw new Error(`unexpected call ${endpoint}`);
    });
    const saved = memoryLedger();
    const summary = await runScan({
      client,
      ledger: saved.ledger,
      network: "solana",
      maxCandidates: 1,
      ledgerPersistence: "local file",
      memoNote: "test",
      now: () => 0,
      jupiter: async () => ({
        rawText: '{"MINT1":{"usdPrice":1.2}}',
        status: 200,
        fetchedAt: "2026-12-02T20:00:01.000Z",
        byMint: { MINT1: { usd: 1.2, raw: "1.2" } },
      }),
    });
    expect(summary.jupiterChecked).toBe(1);
    expect(summary.jupiterDivergent).toBe(1);
    expect(saved.rows.some((row) => row.endpoint === "/jupiter/price/v3")).toBe(true);
    const reasons = JSON.parse(saved.calls[0]?.reasonsJson ?? "[]") as { code: string; message: string }[];
    const divergence = reasons.find((reason) => reason.code === "price_divergence");
    expect(divergence?.message).toBe("CoinGecko and Jupiter prices diverge.");
    expect(divergence?.message).not.toMatch(/\d/);
  });

  it("keeps going when Jupiter has no price for the mint", async () => {
    const { client } = fakeClient("keyless", (endpoint) => {
      if (endpoint === newPoolsPath("solana")) return result(endpoint, poolList("MINT1", "POOL1"));
      throw new Error(`unexpected call ${endpoint}`);
    });
    const saved = memoryLedger();
    const summary = await runScan({
      client,
      ledger: saved.ledger,
      network: "solana",
      maxCandidates: 1,
      ledgerPersistence: "local file",
      memoNote: "test",
      now: () => 0,
      jupiter: async () => ({
        rawText: "{}",
        status: 200,
        fetchedAt: "2026-12-02T20:00:01.000Z",
        byMint: { MINT1: null },
      }),
    });
    expect(summary.jupiterMissing).toBe(1);
    expect(summary.jupiterDivergent).toBe(0);
    expect(summary.callsWritten).toBe(1);
    const reasons = JSON.parse(saved.calls[0]?.reasonsJson ?? "[]") as { code: string }[];
    expect(reasons.some((reason) => reason.code === "price_divergence")).toBe(false);
  });
});
