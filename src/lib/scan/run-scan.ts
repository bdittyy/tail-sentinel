import {
  CoinGeckoRequestError,
  isPlanGateError,
  type CoinGeckoClient,
  type CoinGeckoResult,
  type QueryParams,
} from "../coingecko/client.js";
import type { CoinGeckoTier } from "../coingecko/capabilities.js";
import {
  MEGAFILTER_PATH,
  megafilterParams,
  newPoolsPath,
  tokenInfoPath,
  topHoldersPath,
} from "../coingecko/paths.js";
import type { EvidenceLedger } from "../ledger/ledger.js";
import { parsePoolList, selectCandidates, type PoolCandidate } from "./pools.js";

export interface ScanSummary {
  tier: CoinGeckoTier;
  poolSource: "new_pools" | "megafilter";
  poolsFound: number;
  candidatesSelected: number;
  tokenInfoOk: number;
  tokenInfoFailed: number;
  tokenInfoSkipped: number;
  tokenInfoNote: string;
  megafilterNote: string;
  topHoldersFetched: number;
  topHoldersSkipped: number;
  topHoldersNote: string;
  ledgerRowsWritten: number;
  ledgerRowsTotal: number;
  ledgerPersistence: string;
  durationMs: number;
}

export interface RunScanOptions {
  client: CoinGeckoClient;
  ledger: EvidenceLedger;
  network: string;
  maxCandidates: number;
  ledgerPersistence: string;
  now?: () => number;
}

const TOKEN_INFO_KEYLESS_NOTE =
  "skipped because no Demo or Analyst key is set. CoinGecko returns 401 for /tokens/{address}/info without a key, so those calls are not sent.";

const ANALYST_SKIP_NOTE = "skipped (Analyst plan and above; set COINGECKO_PRO_API_KEY)";

export async function runScan(options: RunScanOptions): Promise<ScanSummary> {
  const started = (options.now ?? Date.now)();
  const { client, ledger, network, maxCandidates } = options;
  const written = { count: 0 };

  const newPools = await fetchLogged(client, ledger, written, newPoolsPath(network), {
    include: "base_token,quote_token,dex",
    page: 1,
  });
  const newPoolCandidates = readPools(newPools);

  let megafilterNote = ANALYST_SKIP_NOTE;
  let megaCandidates: PoolCandidate[] | null = null;
  if (client.capabilities.megafilter) {
    try {
      const mega = await fetchLogged(client, ledger, written, MEGAFILTER_PATH, megafilterParams(network));
      const parsed = readPools(mega);
      if (parsed.length > 0) {
        megaCandidates = parsed;
        megafilterNote = "used for candidates";
      } else {
        megafilterNote = "returned no pools; new pools used instead";
      }
    } catch (err) {
      if (isPlanGateError(err)) {
        megafilterNote = "refused for this key; new pools used instead";
      } else if (err instanceof CoinGeckoRequestError) {
        megafilterNote = `failed (${err.status}); new pools used instead`;
      } else {
        throw err;
      }
    }
  }

  const poolSource = megaCandidates ? "megafilter" : "new_pools";
  const sourcePools = megaCandidates ?? newPoolCandidates;
  const candidates = selectCandidates(sourcePools, maxCandidates);

  const tokenInfo = await fetchPerCandidate({
    enabled: client.capabilities.tokenInfo,
    disabledNote: TOKEN_INFO_KEYLESS_NOTE,
    candidates,
    client,
    ledger,
    written,
    pathFor: (candidate) => tokenInfoPath(network, candidate.baseTokenAddress),
  });

  const topHolders = await fetchPerCandidate({
    enabled: client.capabilities.topHolders,
    disabledNote: ANALYST_SKIP_NOTE,
    candidates,
    client,
    ledger,
    written,
    pathFor: (candidate) => topHoldersPath(network, candidate.baseTokenAddress),
    params: { holders: "max" },
  });

  return {
    tier: client.tier,
    poolSource,
    poolsFound: sourcePools.length,
    candidatesSelected: candidates.length,
    tokenInfoOk: tokenInfo.ok,
    tokenInfoFailed: tokenInfo.failed,
    tokenInfoSkipped: tokenInfo.skipped,
    tokenInfoNote: tokenInfo.note,
    megafilterNote,
    topHoldersFetched: topHolders.ok,
    topHoldersSkipped: topHolders.skipped,
    topHoldersNote: topHolders.note,
    ledgerRowsWritten: written.count,
    ledgerRowsTotal: await ledger.count(),
    ledgerPersistence: options.ledgerPersistence,
    durationMs: (options.now ?? Date.now)() - started,
  };
}

export function formatSummary(summary: ScanSummary): string {
  return [
    "Tail Sentinel scan complete",
    `tier: ${summary.tier}`,
    `pool source: ${summary.poolSource}`,
    `pools found: ${summary.poolsFound}`,
    `candidates selected: ${summary.candidatesSelected}`,
    `token info ok: ${summary.tokenInfoOk}`,
    `token info failed: ${summary.tokenInfoFailed}`,
    `token info skipped: ${summary.tokenInfoSkipped}`,
    `token info note: ${summary.tokenInfoNote}`,
    `megafilter: ${summary.megafilterNote}`,
    `top holders fetched: ${summary.topHoldersFetched}`,
    `top holders skipped: ${summary.topHoldersSkipped}`,
    `top holders note: ${summary.topHoldersNote}`,
    `ledger rows written: ${summary.ledgerRowsWritten}`,
    `ledger rows total: ${summary.ledgerRowsTotal}`,
    `ledger: ${summary.ledgerPersistence}`,
    `duration_ms: ${summary.durationMs}`,
    "Data by CoinGecko API",
  ].join("\n");
}

interface Counter {
  count: number;
}

async function fetchLogged(
  client: CoinGeckoClient,
  ledger: EvidenceLedger,
  written: Counter,
  endpoint: string,
  params?: QueryParams,
): Promise<CoinGeckoResult> {
  try {
    const result = await client.get(endpoint, params);
    if (!result.fromCache && (await remember(ledger, result))) written.count += 1;
    return result;
  } catch (err) {
    if (err instanceof CoinGeckoRequestError && err.bodyText) {
      const saved = await ledger.record({
        endpoint: err.endpoint,
        params: err.params,
        fetchedAt: err.fetchedAt,
        httpStatus: err.status,
        bodyJson: err.bodyText,
      });
      if (saved.inserted) written.count += 1;
    }
    throw err;
  }
}

async function remember(ledger: EvidenceLedger, result: CoinGeckoResult): Promise<boolean> {
  const saved = await ledger.record({
    endpoint: result.endpoint,
    params: result.params,
    fetchedAt: result.fetchedAt,
    httpStatus: result.status,
    bodyJson: result.rawText,
  });
  return saved.inserted;
}

function readPools(result: CoinGeckoResult): PoolCandidate[] {
  try {
    return parsePoolList(result.body);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "unknown error";
    throw new Error(`Could not read pools from ${result.endpoint}: ${detail}`);
  }
}

interface PerCandidateOptions {
  enabled: boolean;
  disabledNote: string;
  candidates: PoolCandidate[];
  client: CoinGeckoClient;
  ledger: EvidenceLedger;
  written: Counter;
  pathFor: (candidate: PoolCandidate) => string;
  params?: QueryParams;
}

interface PerCandidateResult {
  ok: number;
  failed: number;
  skipped: number;
  note: string;
}

async function fetchPerCandidate(options: PerCandidateOptions): Promise<PerCandidateResult> {
  if (!options.enabled) {
    return {
      ok: 0,
      failed: 0,
      skipped: options.candidates.length,
      note: options.disabledNote,
    };
  }
  if (options.candidates.length === 0) {
    return { ok: 0, failed: 0, skipped: 0, note: "no candidates" };
  }

  let ok = 0;
  let failed = 0;
  let skipped = 0;
  let blocked = false;
  let note = "fetched";

  for (const candidate of options.candidates) {
    if (blocked) {
      skipped += 1;
      continue;
    }
    try {
      await fetchLogged(options.client, options.ledger, options.written, options.pathFor(candidate), options.params);
      ok += 1;
    } catch (err) {
      if (isPlanGateError(err)) {
        blocked = true;
        failed += 1;
        note = "CoinGecko refused this endpoint for the current key; remaining tokens were not requested";
        continue;
      }
      if (err instanceof CoinGeckoRequestError) {
        failed += 1;
        note = "some tokens returned an error; the response is in the ledger";
        continue;
      }
      throw err;
    }
  }

  return { ok, failed, skipped, note };
}
