/**
 * Server-side CoinGecko HTTP client.
 *
 * Do not import this from a browser component. The API key is passed in by
 * server code (the scanner, and later a Next.js server route). It is sent
 * only as a request header, never in the URL, where it would leak into logs.
 */

import {
  capabilitiesForTier,
  defaultMinIntervalMs,
  type Capabilities,
  type CoinGeckoTier,
} from "./capabilities.js";

const KEYLESS_ORIGIN = "https://api.coingecko.com";
const PRO_ORIGIN = "https://pro-api.coingecko.com";
const API_PREFIX = "/api/v3";

const DEMO_HEADER = "x-cg-demo-api-key";
const PRO_HEADER = "x-cg-pro-api-key";

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryValue>;

export interface CoinGeckoResult {
  endpoint: string;
  params: Record<string, string>;
  status: number;
  url: string;
  /** Raw response text, unchanged. The ledger stores this, not a re-serialized object. */
  rawText: string;
  body: unknown;
  fetchedAt: string;
  /** True when this result was served from the in-process cache and no HTTP call was made. */
  fromCache: boolean;
}

export interface CoinGeckoClient {
  readonly tier: CoinGeckoTier;
  readonly capabilities: Capabilities;
  get(endpoint: string, params?: QueryParams): Promise<CoinGeckoResult>;
}

export interface CoinGeckoClientOptions {
  demoApiKey?: string;
  proApiKey?: string;
  /** Overrides the tier default. */
  minIntervalMs?: number;
  /** 0 disables the cache. */
  cacheTtlMs?: number;
  /** Extra attempts after the first, used for network errors, 429, and 5xx. */
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Added to exponential backoff. Tests pass () => 0. */
  jitterMs?: () => number;
}

export class CoinGeckoRequestError extends Error {
  readonly name = "CoinGeckoRequestError";

  constructor(
    message: string,
    readonly status: number,
    readonly endpoint: string,
    readonly params: Record<string, string>,
    readonly bodyText: string,
    readonly fetchedAt: string,
  ) {
    super(message);
  }
}

/**
 * True when CoinGecko refused the endpoint because the current tier cannot call it.
 * An invalid key is not a plan gate: that should fail the scan, not be skipped quietly.
 */
export function isPlanGateError(err: unknown): err is CoinGeckoRequestError {
  if (!(err instanceof CoinGeckoRequestError)) return false;
  if (err.status !== 401 && err.status !== 403) return false;
  const message = `${err.message}\n${err.bodyText}`.toLowerCase();
  if (message.includes("invalid api key") || message.includes("invalid key")) return false;
  return (
    message.includes("without api key") ||
    message.includes("not allowed for this endpoint") ||
    message.includes("api plan") ||
    message.includes("analyst") ||
    message.includes("only available")
  );
}

interface ResolvedAuth {
  tier: CoinGeckoTier;
  origin: string;
  headers: Record<string, string>;
}

export function resolveAuth(demoApiKey?: string, proApiKey?: string): ResolvedAuth {
  assertServer();
  const pro = cleanKey(proApiKey);
  const demo = cleanKey(demoApiKey);
  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": "TailSentinel/0.1",
  };

  if (pro) {
    assertHeaderSafe(pro);
    headers[PRO_HEADER] = pro;
    return { tier: "pro", origin: PRO_ORIGIN, headers };
  }
  if (demo) {
    assertHeaderSafe(demo);
    headers[DEMO_HEADER] = demo;
    return { tier: "demo", origin: KEYLESS_ORIGIN, headers };
  }
  return { tier: "keyless", origin: KEYLESS_ORIGIN, headers };
}

export function createCoinGeckoClient(options: CoinGeckoClientOptions = {}): CoinGeckoClient {
  const auth = resolveAuth(options.demoApiKey, options.proApiKey);
  const capabilities = capabilitiesForTier(auth.tier);
  const minIntervalMs = options.minIntervalMs ?? defaultMinIntervalMs(auth.tier);
  const cacheTtlMs = options.cacheTtlMs ?? 0;
  const maxRetries = options.maxRetries ?? 4;
  if (!Number.isInteger(maxRetries) || maxRetries < 0) {
    throw new Error("maxRetries must be a whole number of 0 or more.");
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const jitterMs = options.jitterMs ?? (() => Math.floor(Math.random() * 250));
  const limiter = new IntervalLimiter(minIntervalMs, sleep, now);
  const cache = new Map<string, { expiresAt: number; result: CoinGeckoResult }>();

  return {
    tier: auth.tier,
    capabilities,
    async get(endpoint, params) {
      assertEndpoint(endpoint);
      const normalized = normalizeParams(params);
      const cacheKey = `${endpoint}?${canonicalQuery(normalized)}`;
      const cached = readCache(cache, cacheKey, cacheTtlMs, now);
      if (cached) return cached;

      const url = `${auth.origin}${API_PREFIX}${endpoint}${canonicalQuery(normalized) ? `?${canonicalQuery(normalized)}` : ""}`;
      assertUrlHasNoKey(url, auth.headers);
      const attempts = maxRetries + 1;
      let lastError: CoinGeckoRequestError | undefined;

      for (let attempt = 0; attempt < attempts; attempt++) {
        await limiter.wait();
        let response: Response;
        try {
          response = await fetchImpl(url, {
            method: "GET",
            headers: auth.headers,
            signal: AbortSignal.timeout(20_000),
          });
        } catch (err) {
          const fetchedAt = new Date(now()).toISOString();
          lastError = new CoinGeckoRequestError(
            `CoinGecko request failed (network) ${endpoint}: ${errorText(err)}`,
            0,
            endpoint,
            normalized,
            "",
            fetchedAt,
          );
          if (attempt < attempts - 1) {
            await sleep(backoffMs(attempt, jitterMs));
            continue;
          }
          throw lastError;
        }

        const bodyText = await response.text();
        const fetchedAt = new Date(now()).toISOString();

        if (response.status === 429 || response.status >= 500) {
          lastError = new CoinGeckoRequestError(
            describeHttpError(response.status, endpoint, bodyText),
            response.status,
            endpoint,
            normalized,
            bodyText,
            fetchedAt,
          );
          if (attempt < attempts - 1) {
            const retryAfter = parseRetryAfter(response.headers.get("retry-after"), now());
            await sleep(retryAfter ?? backoffMs(attempt, jitterMs));
            continue;
          }
          throw lastError;
        }

        if (!response.ok) {
          throw new CoinGeckoRequestError(
            describeHttpError(response.status, endpoint, bodyText),
            response.status,
            endpoint,
            normalized,
            bodyText,
            fetchedAt,
          );
        }

        let body: unknown;
        try {
          body = JSON.parse(bodyText) as unknown;
        } catch {
          throw new CoinGeckoRequestError(
            `CoinGecko returned non-JSON (${response.status}) ${endpoint}`,
            response.status,
            endpoint,
            normalized,
            bodyText,
            fetchedAt,
          );
        }

        const result: CoinGeckoResult = {
          endpoint,
          params: normalized,
          status: response.status,
          url,
          rawText: bodyText,
          body,
          fetchedAt,
          fromCache: false,
        };
        writeCache(cache, cacheKey, result, cacheTtlMs, now);
        return result;
      }

      throw lastError ?? new CoinGeckoRequestError("CoinGecko request failed", 0, endpoint, normalized, "", new Date(now()).toISOString());
    },
  };
}

export function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) return null;
    return Math.min(60_000, Math.max(0, Math.round(seconds * 1000)));
  }
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.min(60_000, Math.max(0, date - nowMs));
}

function readCache(
  cache: Map<string, { expiresAt: number; result: CoinGeckoResult }>,
  key: string,
  ttlMs: number,
  now: () => number,
): CoinGeckoResult | undefined {
  if (ttlMs <= 0) return undefined;
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= now()) {
    cache.delete(key);
    return undefined;
  }
  return { ...hit.result, fromCache: true };
}

function writeCache(
  cache: Map<string, { expiresAt: number; result: CoinGeckoResult }>,
  key: string,
  result: CoinGeckoResult,
  ttlMs: number,
  now: () => number,
): void {
  if (ttlMs <= 0) return;
  cache.set(key, { expiresAt: now() + ttlMs, result });
}

class IntervalLimiter {
  private nextAt = 0;
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private readonly intervalMs: number,
    private readonly sleep: (ms: number) => Promise<void>,
    private readonly now: () => number,
  ) {}

  wait(): Promise<void> {
    const run = this.tail.then(async () => {
      const delay = Math.max(0, this.nextAt - this.now());
      this.nextAt = Math.max(this.nextAt, this.now()) + this.intervalMs;
      if (delay > 0) await this.sleep(delay);
    });
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

function backoffMs(attempt: number, jitterMs: () => number): number {
  const base = Math.min(30_000, 1_000 * 2 ** attempt);
  const jitter = Math.max(0, jitterMs());
  return Math.min(60_000, base + jitter);
}

export function normalizeParams(params: QueryParams | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!params) return out;
  for (const key of Object.keys(params).sort()) {
    const value = params[key];
    if (value === undefined || value === null || value === "") continue;
    out[key] = String(value);
  }
  return out;
}

export function canonicalQuery(params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const key of Object.keys(params).sort()) {
    search.append(key, params[key]);
  }
  return search.toString();
}

function describeHttpError(status: number, endpoint: string, bodyText: string): string {
  const detail = errorDetail(bodyText);
  return detail
    ? `CoinGecko request failed (${status}) ${endpoint}: ${detail}`
    : `CoinGecko request failed (${status}) ${endpoint}`;
}

function errorDetail(bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as {
      status?: { error_message?: unknown };
      error?: unknown;
    };
    const message = parsed?.status?.error_message ?? parsed?.error;
    if (typeof message === "string") return message.slice(0, 300);
  } catch {
    // Body was not JSON. Leave it out of the message so we don't dump HTML.
  }
  return "";
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 300);
  return "unknown error";
}

function cleanKey(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function assertHeaderSafe(value: string): void {
  if (/[\r\n]/.test(value)) {
    throw new Error("The CoinGecko API key contains a newline and was refused.");
  }
}

function assertEndpoint(endpoint: string): void {
  if (!endpoint.startsWith("/") || endpoint.includes("?") || endpoint.includes("://")) {
    throw new Error("CoinGecko endpoint must be a path starting with / and must not include a query string.");
  }
}

function assertUrlHasNoKey(url: string, headers: Record<string, string>): void {
  for (const header of [DEMO_HEADER, PRO_HEADER]) {
    const key = headers[header];
    if (key && url.includes(key)) {
      throw new Error("Refusing to send the CoinGecko API key in the URL.");
    }
  }
}

function assertServer(): void {
  // `window` is not a name in this file's types (no DOM lib). A browser
  // still has it on globalThis; Node does not. The key must never ship to a page.
  const browserWindow = (globalThis as { window?: unknown }).window;
  if (browserWindow !== undefined) {
    throw new Error("The CoinGecko client can only run on the server.");
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
