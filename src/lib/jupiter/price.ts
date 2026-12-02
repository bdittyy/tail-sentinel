import { canonicalParamsJson, openLedger, type EvidenceLedger } from "../ledger/ledger";
import { divergenceExceedsThreshold, divergencePercent, jupiterUsd, rawUsdPrice } from "./divergence";

export const JUPITER_LEDGER_ENDPOINT = "/jupiter/price/v3";
export const DEFAULT_JUPITER_PRICE_URL = "https://lite-api.jup.ag/price/v3";
const FRESH_MS = 15 * 60 * 1000;

export interface JupiterMintPrice {
  usd: number;
  /** Digits copied from the raw response. */
  raw: string;
}

export interface JupiterPriceResponse {
  rawText: string;
  status: number;
  fetchedAt: string;
  byMint: Record<string, JupiterMintPrice | null>;
}

const memory = new Map<string, { at: number; response: JupiterPriceResponse; stored: boolean }>();

export async function fetchJupiterPrices(
  mints: string[],
  options: { url?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<JupiterPriceResponse> {
  const unique = [...new Set(mints.map((mint) => mint.trim()).filter((mint) => mint.length > 0))];
  const fetchedAt = new Date().toISOString();
  if (unique.length === 0) {
    return { rawText: "{}", status: 200, fetchedAt, byMint: {} };
  }
  const base = options.url ?? DEFAULT_JUPITER_PRICE_URL;
  const url = `${base}?ids=${unique.map((mint) => encodeURIComponent(mint)).join(",")}`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
  });
  const rawText = await response.text();
  return {
    rawText,
    status: response.status,
    fetchedAt,
    byMint: pricesFrom(rawText, unique),
  };
}

export function pricesFrom(rawText: string, mints: string[]): Record<string, JupiterMintPrice | null> {
  let body: unknown = null;
  try {
    body = JSON.parse(rawText) as unknown;
  } catch {
    body = null;
  }
  const byMint: Record<string, JupiterMintPrice | null> = {};
  for (const mint of mints) {
    const usd = jupiterUsd(body, mint);
    const raw = rawUsdPrice(rawText, mint);
    byMint[mint] = usd != null && raw != null ? { usd, raw } : null;
  }
  return byMint;
}

export interface JupiterComparison {
  mint: string;
  coingeckoPriceUsd: string | null;
  jupiterPriceUsd: string | null;
  divergencePct: number | null;
  flagged: boolean;
  stored: boolean;
  note: string;
  fetchedAt: string | null;
}

/**
 * Live Jupiter price for a call page.
 * A Turso ledger stores the response. Demo mode fetches and does not write the snapshot.
 * A row younger than 15 minutes is reused so the page refresh does not hammer the API.
 */
export async function loadJupiterComparison(input: {
  mint: string;
  coingeckoPriceUsd: string | null;
  persist: boolean;
}): Promise<JupiterComparison> {
  const cg = input.coingeckoPriceUsd != null ? Number(input.coingeckoPriceUsd) : null;
  try {
    const quote = await freshQuote(input.mint, input.persist);
    const hit = quote.response.byMint[input.mint] ?? null;
    const jupiter = hit?.usd ?? null;
    const pct = cg != null && Number.isFinite(cg) && jupiter != null ? divergencePercent(cg, jupiter) : null;
    const flagged = divergenceExceedsThreshold(pct);
    let note: string;
    if (quote.response.status !== 200) {
      note = "Jupiter did not return a price. The CoinGecko figure is unchanged.";
    } else if (!hit) {
      note = "Jupiter has no price for this mint. That is not a verdict.";
    } else if (cg == null || cg === 0) {
      note = "CoinGecko did not store a price for this call, so there is no divergence to flag.";
    } else if (flagged) {
      note = "The gap is wider than 5%. New scans record that as a Caution reason. This page does not change a saved verdict.";
    } else {
      note = "The two prices are within 5%.";
    }
    if (!quote.stored && input.persist && !quote.fromMemory) {
      note = `${note} The response was not written to the ledger.`;
    }
    if (!input.persist) {
      note = `${note} Demo mode does not write this check into the snapshot.`;
    }
    return {
      mint: input.mint,
      coingeckoPriceUsd: input.coingeckoPriceUsd,
      jupiterPriceUsd: hit?.raw ?? null,
      divergencePct: pct != null && Number.isFinite(pct) ? pct : null,
      flagged,
      stored: quote.stored,
      note,
      fetchedAt: quote.response.fetchedAt,
    };
  } catch {
    return {
      mint: input.mint,
      coingeckoPriceUsd: input.coingeckoPriceUsd,
      jupiterPriceUsd: null,
      divergencePct: null,
      flagged: false,
      stored: false,
      note: "Jupiter did not answer. The CoinGecko price is unchanged.",
      fetchedAt: null,
    };
  }
}

async function freshQuote(
  mint: string,
  persist: boolean,
): Promise<{ response: JupiterPriceResponse; stored: boolean; fromMemory: boolean }> {
  const cached = memory.get(mint);
  if (cached && Date.now() - cached.at < FRESH_MS) {
    return { response: cached.response, stored: cached.stored, fromMemory: true };
  }
  if (persist) {
    const ledger = await openWritableLedger();
    if (ledger) {
      try {
        const existing = await ledger.latestEvidence(JUPITER_LEDGER_ENDPOINT, { ids: mint });
        if (existing && Date.now() - Date.parse(existing.fetchedAt) < FRESH_MS) {
          const response: JupiterPriceResponse = {
            rawText: existing.bodyJson,
            status: existing.httpStatus,
            fetchedAt: existing.fetchedAt,
            byMint: pricesFrom(existing.bodyJson, [mint]),
          };
          memory.set(mint, { at: Date.now(), response, stored: true });
          return { response, stored: true, fromMemory: false };
        }
        const response = await fetchJupiterPrices([mint]);
        await ledger.record({
          endpoint: JUPITER_LEDGER_ENDPOINT,
          params: { ids: mint },
          fetchedAt: response.fetchedAt,
          httpStatus: response.status,
          bodyJson: response.rawText,
        });
        memory.set(mint, { at: Date.now(), response, stored: true });
        return { response, stored: true, fromMemory: false };
      } finally {
        ledger.close();
      }
    }
  }
  const response = await fetchJupiterPrices([mint]);
  memory.set(mint, { at: Date.now(), response, stored: false });
  return { response, stored: false, fromMemory: false };
}

async function openWritableLedger(): Promise<EvidenceLedger | null> {
  const url = process.env.TURSO_DATABASE_URL?.trim() ?? "";
  const token = process.env.TURSO_AUTH_TOKEN?.trim() ?? "";
  if (!url || !token) return null;
  try {
    return await openLedger({ url, authToken: token });
  } catch {
    return null;
  }
}

/** Used by tests that want a stable params string. */
export function jupiterParamsJson(mint: string): string {
  return canonicalParamsJson({ ids: mint });
}
