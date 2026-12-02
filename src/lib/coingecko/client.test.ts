import { describe, expect, it, vi } from "vitest";

import { capabilitiesForTier } from "./capabilities.js";
import {
  CoinGeckoRequestError,
  createCoinGeckoClient,
  isPlanGateError,
  type CoinGeckoClientOptions,
} from "./client.js";

const DEMO_KEY = "demo-key-not-real";
const PRO_KEY = "pro-key-not-real";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function client(overrides: CoinGeckoClientOptions) {
  return createCoinGeckoClient({
    minIntervalMs: 0,
    cacheTtlMs: 0,
    maxRetries: 4,
    sleep: async () => {},
    jitterMs: () => 0,
    now: () => Date.parse("2026-12-02T20:00:00.000Z"),
    ...overrides,
  });
}

describe("CoinGecko client auth", () => {
  it("calls the public host with no key header when no key is set", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [] }));
    const cg = client({ fetchImpl });
    expect(cg.tier).toBe("keyless");
    expect(cg.capabilities).toEqual(capabilitiesForTier("keyless"));

    await cg.get("/onchain/networks/solana/new_pools", { page: 1 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe("https://api.coingecko.com/api/v3/onchain/networks/solana/new_pools?page=1");
    expect(init.headers["x-cg-demo-api-key"]).toBeUndefined();
    expect(init.headers["x-cg-pro-api-key"]).toBeUndefined();
  });

  it("sends a demo key as a header on the public host", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [] }));
    const cg = client({ fetchImpl, demoApiKey: `  ${DEMO_KEY}  ` });
    expect(cg.tier).toBe("demo");
    expect(cg.capabilities.tokenInfo).toBe(true);
    expect(cg.capabilities.trades).toBe(true);
    expect(cg.capabilities.ohlcv).toBe(true);
    expect(cg.capabilities.megafilter).toBe(false);
    expect(cg.capabilities.topHolders).toBe(false);

    await cg.get("/ping");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe("https://api.coingecko.com/api/v3/ping");
    expect(url).not.toContain(DEMO_KEY);
    expect(init.headers["x-cg-demo-api-key"]).toBe(DEMO_KEY);
  });

  it("prefers a pro key and the pro host when both keys are set", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [] }));
    const cg = client({ fetchImpl, demoApiKey: DEMO_KEY, proApiKey: PRO_KEY });
    expect(cg.tier).toBe("pro");
    expect(cg.capabilities.megafilter).toBe(true);
    expect(cg.capabilities.topHolders).toBe(true);

    await cg.get("/onchain/pools/megafilter", { networks: "solana", page: 1 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url.startsWith("https://pro-api.coingecko.com/api/v3/onchain/pools/megafilter?")).toBe(true);
    expect(url).toContain("networks=solana");
    expect(url).toContain("page=1");
    expect(url).not.toContain(PRO_KEY);
    expect(url).not.toContain(DEMO_KEY);
    expect(init.headers["x-cg-pro-api-key"]).toBe(PRO_KEY);
    expect(init.headers["x-cg-demo-api-key"]).toBeUndefined();
  });

  it("treats a blank key as no key", () => {
    const cg = client({ demoApiKey: "   ", proApiKey: "" });
    expect(cg.tier).toBe("keyless");
  });
});

describe("CoinGecko client retries, cache, and pacing", () => {
  it("retries a 429 and returns the raw successful body", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ status: { error_message: "slow down" } }, 429, { "retry-after": "2" }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: "pool" }] }, 200));
    const sleeps: number[] = [];
    const cg = client({
      fetchImpl,
      maxRetries: 3,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const result = await cg.get("/onchain/networks/solana/new_pools");

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([2_000]);
    expect(result.status).toBe(200);
    expect(result.fromCache).toBe(false);
    expect(result.rawText).toBe(JSON.stringify({ data: [{ id: "pool" }] }));
    expect(result.body).toEqual({ data: [{ id: "pool" }] });
    expect(result.fetchedAt).toBe("2026-12-02T20:00:00.000Z");
  });

  it("retries a 503 and does not retry a 404", async () => {
    const serverError = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ status: { error_message: "unavailable" } }, 503))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, 200));
    const sleeps: number[] = [];
    const recovered = client({
      fetchImpl: serverError,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await recovered.get("/ping");
    expect(serverError).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1_000]);

    const missing = vi.fn(async () => jsonResponse({ status: { error_message: "missing" } }, 404));
    const cg = client({ fetchImpl: missing });
    await expect(cg.get("/missing")).rejects.toMatchObject({ status: 404 });
    expect(missing).toHaveBeenCalledTimes(1);
  });

  it("gives up after the retry budget and keeps the error body off the key", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ status: { error_message: "slow down" } }, 429));
    const cg = client({ fetchImpl, proApiKey: PRO_KEY, maxRetries: 1, sleep: async () => {} });
    const error = await cg.get("/ping").catch((err: unknown) => err);
    expect(error).toBeInstanceOf(CoinGeckoRequestError);
    expect(error).toMatchObject({ status: 429 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect((error as Error).message).not.toContain(PRO_KEY);
    expect((error as CoinGeckoRequestError).bodyText).toContain("slow down");
  });

  it("retries a network failure once", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const cg = client({ fetchImpl, maxRetries: 2, sleep: async () => {} });
    const result = await cg.get("/ping");
    expect(result.body).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("serves a second identical call from cache and skips the network", async () => {
    let clock = 1_000;
    const fetchImpl = vi.fn(async () => jsonResponse({ n: 1 }));
    const cg = client({
      fetchImpl,
      cacheTtlMs: 5_000,
      now: () => clock,
    });
    const first = await cg.get("/ping", { page: 1 });
    clock = 2_000;
    const second = await cg.get("/ping", { page: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(second.fromCache).toBe(true);
    expect(second.rawText).toBe(first.rawText);
    expect(second.fetchedAt).toBe(first.fetchedAt);

    clock = 7_000;
    await cg.get("/ping", { page: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("waits between calls when a minimum interval is set", async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: true }));
    const cg = client({
      fetchImpl,
      minIntervalMs: 1_000,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });
    await cg.get("/a");
    await cg.get("/b");
    expect(sleeps).toEqual([1_000]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("isPlanGateError", () => {
  function gate(status: number, message: string): CoinGeckoRequestError {
    return new CoinGeckoRequestError(
      `CoinGecko request failed (${status}) /info: ${message}`,
      status,
      "/info",
      {},
      JSON.stringify({ status: { error_message: message } }),
      "2026-12-02T20:00:00.000Z",
    );
  }

  it("recognizes a keyless or plan refusal and ignores an invalid key", () => {
    expect(
      isPlanGateError(
        gate(401, "Requests without API key are not allowed for this endpoint. Sign up for an API plan."),
      ),
    ).toBe(true);
    expect(isPlanGateError(gate(403, "This endpoint is only available to Analyst, Lite, Pro, and Enterprise plan."))).toBe(
      true,
    );
    expect(isPlanGateError(gate(401, "Invalid API key"))).toBe(false);
    expect(isPlanGateError(gate(404, "Token not found"))).toBe(false);
    expect(isPlanGateError(new Error("nope"))).toBe(false);
  });
});
