import { sha256, type EvidenceLedger, type StoredCall } from "../ledger/ledger.js";
import {
  CoinGeckoRequestError,
  isPlanGateError,
  type CoinGeckoClient,
  type QueryParams,
} from "../coingecko/client.js";
import type { CoinGeckoTier } from "../coingecko/capabilities.js";
import {
  MEGAFILTER_PATH,
  megafilterParams,
  newPoolsPath,
  ohlcvParams,
  poolOhlcvPath,
  poolTradesPath,
  tokenInfoPath,
  topHoldersPath,
} from "../coingecko/paths.js";
import { GeminiConfigError } from "../gemini/narrator.js";
import { templateMemo, type NarratorInput } from "./memo.js";
import { parsePoolList, selectCandidates, type PoolCandidate } from "./pools.js";
import { priceDivergenceReason } from "../jupiter/divergence.js";
import { JUPITER_LEDGER_ENDPOINT, type JupiterPriceResponse } from "../jupiter/price.js";
import { assessCandidate, decideVerdict, scoreFromReasons, type EvidenceBody } from "./risk.js";
import { verifyMemo, type MemoDraft } from "./verify.js";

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
  tradesFetched: number;
  tradesSkipped: number;
  tradesNote: string;
  ohlcvFetched: number;
  ohlcvSkipped: number;
  ohlcvNote: string;
  callsWritten: number;
  callsTotal: number;
  verdictWatch: number;
  verdictCaution: number;
  verdictAvoid: number;
  memosLlm: number;
  memosTemplate: number;
  geminiFailures: number;
  claimsVerified: number;
  claimsDropped: number;
  ledgerRowsWritten: number;
  ledgerRowsTotal: number;
  ledgerPersistence: string;
  memoNote: string;
  jupiterChecked: number;
  jupiterMissing: number;
  jupiterDivergent: number;
  jupiterNote: string;
  durationMs: number;
  scannedAt: string;
}

export interface RunScanOptions {
  client: CoinGeckoClient;
  ledger: EvidenceLedger;
  network: string;
  maxCandidates: number;
  ledgerPersistence: string;
  memoNote: string;
  /** When set, each candidate tries Gemini first and falls back to the template. */
  writeMemo?: (input: NarratorInput) => Promise<MemoDraft>;
  /** When set, each new call fetches a Jupiter price and stores the raw response. */
  jupiter?: (mint: string) => Promise<JupiterPriceResponse>;
  now?: () => number;
}

const TOKEN_INFO_KEYLESS_NOTE =
  "skipped because no Demo or Analyst key is set. CoinGecko returns 401 for this endpoint without a key, so those calls are not sent.";

const ANALYST_SKIP_NOTE = "skipped (Analyst plan and above; set COINGECKO_PRO_API_KEY)";

interface Counter {
  count: number;
}

interface Slot {
  evidenceId: string | null;
  body: unknown;
  status: number | null;
}

interface ClassResult {
  slots: Slot[];
  ok: number;
  failed: number;
  skipped: number;
  note: string;
}

export async function runScan(options: RunScanOptions): Promise<ScanSummary> {
  const startedMs = (options.now ?? Date.now)();
  const scannedAt = new Date(startedMs).toISOString();
  const { client, ledger, network, maxCandidates } = options;
  const written = { count: 0 };

  const newPools = await fetchLogged(client, ledger, written, newPoolsPath(network), {
    include: "base_token,quote_token,dex",
    page: 1,
  });
  if (!newPools.ok || !newPools.evidenceId) {
    throw new Error(`CoinGecko new pools request failed (${newPools.status}). The error body, when one was sent, is in the ledger.`);
  }
  const newPoolCandidates = readPools(newPools.body, newPools.endpoint);

  let megafilterNote = ANALYST_SKIP_NOTE;
  let megaCandidates: PoolCandidate[] | null = null;
  let megaEvidenceId: string | null = null;
  if (client.capabilities.megafilter) {
    const mega = await fetchLogged(client, ledger, written, MEGAFILTER_PATH, megafilterParams(network));
    if (mega.planGate) {
      megafilterNote = "refused for this key; new pools used instead";
    } else if (!mega.ok) {
      megafilterNote = `failed (${mega.status}); new pools used instead`;
    } else {
      megaEvidenceId = mega.evidenceId;
      const parsed = readPools(mega.body, mega.endpoint);
      if (parsed.length > 0) {
        megaCandidates = parsed;
        megafilterNote = "used for candidates";
      } else {
        megafilterNote = "returned no pools; new pools used instead";
      }
    }
  }

  const poolSource = megaCandidates ? "megafilter" : "new_pools";
  const sourcePools = megaCandidates ?? newPoolCandidates;
  const sourceEvidenceId = poolSource === "megafilter" ? megaEvidenceId : newPools.evidenceId;
  if (!sourceEvidenceId) {
    throw new Error("The pool list was fetched but not stored in the ledger, so it cannot be cited.");
  }
  const candidates = selectCandidates(sourcePools, maxCandidates);
  const poolBody = poolSource === "megafilter"
    ? (await bodyFor(ledger, sourceEvidenceId))
    : newPools.body;

  const tokenInfo = await fetchClass({
    enabled: client.capabilities.tokenInfo,
    disabledNote: TOKEN_INFO_KEYLESS_NOTE,
    candidates,
    client,
    ledger,
    written,
    pathFor: (candidate) => tokenInfoPath(network, candidate.baseTokenAddress),
  });
  const topHolders = await fetchClass({
    enabled: client.capabilities.topHolders,
    disabledNote: ANALYST_SKIP_NOTE,
    candidates,
    client,
    ledger,
    written,
    pathFor: (candidate) => topHoldersPath(network, candidate.baseTokenAddress),
    params: { holders: "max" },
  });
  const trades = await fetchClass({
    enabled: client.capabilities.trades,
    disabledNote: TOKEN_INFO_KEYLESS_NOTE,
    candidates,
    client,
    ledger,
    written,
    pathFor: (candidate) => poolTradesPath(network, candidate.poolAddress),
  });
  const ohlcv = await fetchClass({
    enabled: client.capabilities.ohlcv,
    disabledNote: TOKEN_INFO_KEYLESS_NOTE,
    candidates,
    client,
    ledger,
    written,
    pathFor: (candidate) => poolOhlcvPath(network, candidate.poolAddress, "minute"),
    params: ohlcvParams(),
  });

  let callsWritten = 0;
  let verdictWatch = 0;
  let verdictCaution = 0;
  let verdictAvoid = 0;
  let memosLlm = 0;
  let memosTemplate = 0;
  let geminiFailures = 0;
  let claimsVerified = 0;
  let claimsDropped = 0;
  let jupiterChecked = 0;
  let jupiterMissing = 0;
  let jupiterDivergent = 0;
  const jupiterNote = options.jupiter
    ? "checked against Jupiter Price API v3. A missing mint is skipped. A gap wider than 5% is a Caution reason."
    : "not requested";

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (!candidate) continue;
    const assessment = assessCandidate({
      nowMs: startedMs,
      poolIndex: candidate.sourceIndex,
      pool: { id: sourceEvidenceId, body: poolBody },
      tokenInfo: slotBody(tokenInfo.slots[i]),
      topHolders: slotBody(topHolders.slots[i]),
      trades: slotBody(trades.slots[i]),
      ohlcv: slotBody(ohlcv.slots[i]),
      extraEvidenceIds: poolSource === "megafilter" ? [newPools.evidenceId] : megaEvidenceId ? [megaEvidenceId] : [],
    });
    if (options.jupiter) {
      await attachJupiter(options.jupiter, ledger, written, candidate.baseTokenAddress, assessment, {
        checked() {
          jupiterChecked += 1;
        },
        missing() {
          jupiterMissing += 1;
        },
        divergent() {
          jupiterDivergent += 1;
        },
      });
    }

    const narratorInput: NarratorInput = {
      verdict: assessment.verdict,
      reasons: assessment.reasons,
      facts: assessment.facts,
    };
    let draft = templateMemo(narratorInput);
    if (options.writeMemo) {
      try {
        draft = await options.writeMemo(narratorInput);
      } catch (err) {
        // A retired model will 404 on every candidate. Stop, so the job fails
        // instead of quietly publishing five template memos.
        if (err instanceof GeminiConfigError) throw err;
        geminiFailures += 1;
        draft = templateMemo(narratorInput);
      }
    }

    const bodies = new Map<string, string>();
    for (const id of assessment.evidenceIds) {
      const row = await ledger.getById(id);
      if (row) bodies.set(id, row.bodyJson);
    }
    const verification = verifyMemo(draft, assessment.verdict, (id) => bodies.get(id) ?? null);
    const call = toStoredCall({
      scannedAt,
      network,
      candidate,
      verdict: assessment.verdict,
      score: assessment.score,
      reasonsJson: JSON.stringify(assessment.reasons),
      snapshot: assessment.snapshot,
      evidenceIds: assessment.evidenceIds,
      memoText: verification.publishedText,
      memoSource: draft.source,
      verificationJson: JSON.stringify({ ...verification.stats, kept: verification.kept }),
    });
    const saved = await ledger.saveCall(call);
    if (saved.inserted) callsWritten += 1;
    if (assessment.verdict === "Watch") verdictWatch += 1;
    else if (assessment.verdict === "Caution") verdictCaution += 1;
    else verdictAvoid += 1;
    if (draft.source === "llm") memosLlm += 1;
    else memosTemplate += 1;
    claimsVerified += verification.stats.verified;
    claimsDropped += verification.stats.dropped;
  }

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
    tradesFetched: trades.ok,
    tradesSkipped: trades.skipped,
    tradesNote: trades.note,
    ohlcvFetched: ohlcv.ok,
    ohlcvSkipped: ohlcv.skipped,
    ohlcvNote: ohlcv.note,
    callsWritten,
    callsTotal: await ledger.countCalls(),
    verdictWatch,
    verdictCaution,
    verdictAvoid,
    memosLlm,
    memosTemplate,
    geminiFailures,
    claimsVerified,
    claimsDropped,
    ledgerRowsWritten: written.count,
    ledgerRowsTotal: await ledger.count(),
    ledgerPersistence: options.ledgerPersistence,
    memoNote: options.memoNote,
    jupiterChecked,
    jupiterMissing,
    jupiterDivergent,
    jupiterNote,
    durationMs: (options.now ?? Date.now)() - startedMs,
    scannedAt,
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
    `trades fetched: ${summary.tradesFetched}`,
    `trades skipped: ${summary.tradesSkipped}`,
    `trades note: ${summary.tradesNote}`,
    `ohlcv fetched: ${summary.ohlcvFetched}`,
    `ohlcv skipped: ${summary.ohlcvSkipped}`,
    `ohlcv note: ${summary.ohlcvNote}`,
    `calls written: ${summary.callsWritten}`,
    `calls total: ${summary.callsTotal}`,
    `verdicts: watch ${summary.verdictWatch}, caution ${summary.verdictCaution}, avoid ${summary.verdictAvoid}`,
    `memos llm: ${summary.memosLlm}`,
    `memos template: ${summary.memosTemplate}`,
    `gemini failures: ${summary.geminiFailures}`,
    `claims verified: ${summary.claimsVerified}`,
    `claims dropped: ${summary.claimsDropped}`,
    `memo note: ${summary.memoNote}`,
    `jupiter checked: ${summary.jupiterChecked}`,
    `jupiter missing: ${summary.jupiterMissing}`,
    `jupiter divergent: ${summary.jupiterDivergent}`,
    `jupiter note: ${summary.jupiterNote}`,
    `ledger rows written: ${summary.ledgerRowsWritten}`,
    `ledger rows total: ${summary.ledgerRowsTotal}`,
    summary.ledgerPersistence,
    `duration_ms: ${summary.durationMs}`,
    "Not financial advice. Tail Sentinel does not trade.",
    "Data by CoinGecko API",
  ].join("\n");
}

async function attachJupiter(
  jupiter: (mint: string) => Promise<JupiterPriceResponse>,
  ledger: EvidenceLedger,
  written: Counter,
  mint: string,
  assessment: ReturnType<typeof assessCandidate>,
  counts: { checked: () => void; missing: () => void; divergent: () => void },
): Promise<void> {
  let quote: JupiterPriceResponse;
  try {
    quote = await jupiter(mint);
  } catch (err) {
    counts.missing();
    const message = err instanceof Error ? err.message : "Jupiter request failed";
    console.error(`Jupiter price check failed for one token. ${message}`);
    return;
  }
  counts.checked();
  const saved = await ledger.record({
    endpoint: JUPITER_LEDGER_ENDPOINT,
    params: { ids: mint },
    fetchedAt: quote.fetchedAt,
    httpStatus: quote.status,
    bodyJson: quote.rawText,
  });
  if (saved.inserted) written.count += 1;
  assessment.evidenceIds.push(saved.record.id);
  const hit = quote.status === 200 ? quote.byMint[mint] : null;
  if (!hit) {
    counts.missing();
    return;
  }
  const cg = assessment.snapshot.priceUsd != null ? Number(assessment.snapshot.priceUsd) : null;
  const reason = priceDivergenceReason({
    coingeckoUsd: cg,
    jupiterUsd: hit.usd,
    evidenceId: saved.record.id,
    jsonPath: `${mint}.usdPrice`,
    observed: hit.raw,
  });
  if (!reason) return;
  assessment.reasons.push(reason);
  assessment.verdict = decideVerdict(assessment.reasons);
  assessment.score = scoreFromReasons(assessment.reasons);
  counts.divergent();
}

function toStoredCall(input: {
  scannedAt: string;
  network: string;
  candidate: PoolCandidate;
  verdict: string;
  score: number;
  reasonsJson: string;
  snapshot: { priceUsd: string | null; reserveInUsd: string | null; fdvUsd: string | null; volumeH24Usd: string | null };
  evidenceIds: string[];
  memoText: string;
  memoSource: string;
  verificationJson: string;
}): StoredCall {
  return {
    id: sha256([input.network, input.candidate.poolAddress, input.candidate.baseTokenAddress, input.scannedAt].join("\n")),
    scannedAt: input.scannedAt,
    network: input.network,
    poolAddress: input.candidate.poolAddress,
    baseTokenAddress: input.candidate.baseTokenAddress,
    baseTokenSymbol: input.candidate.baseTokenSymbol,
    poolName: input.candidate.poolName,
    verdict: input.verdict,
    score: input.score,
    reasonsJson: input.reasonsJson,
    priceUsd: input.snapshot.priceUsd,
    reserveInUsd: input.snapshot.reserveInUsd,
    fdvUsd: input.snapshot.fdvUsd,
    volumeH24Usd: input.snapshot.volumeH24Usd,
    evidenceIdsJson: JSON.stringify(input.evidenceIds),
    gradeDue1h: plusHours(input.scannedAt, 1),
    gradeDue6h: plusHours(input.scannedAt, 6),
    gradeDue24h: plusHours(input.scannedAt, 24),
    memoText: input.memoText,
    memoSource: input.memoSource,
    verificationJson: input.verificationJson,
  };
}

function plusHours(iso: string, hours: number): string {
  return new Date(Date.parse(iso) + hours * 60 * 60 * 1000).toISOString();
}

function slotBody(slot: Slot | undefined): EvidenceBody | null {
  if (!slot || slot.status !== 200 || !slot.evidenceId) return null;
  return { id: slot.evidenceId, body: slot.body };
}

async function bodyFor(ledger: EvidenceLedger, id: string): Promise<unknown> {
  const row = await ledger.getById(id);
  if (!row) throw new Error("A stored pool list could not be read back from the ledger.");
  return JSON.parse(row.bodyJson) as unknown;
}

interface FetchHit {
  ok: boolean;
  status: number;
  evidenceId: string | null;
  body: unknown;
  endpoint: string;
  planGate: boolean;
}

async function fetchLogged(
  client: CoinGeckoClient,
  ledger: EvidenceLedger,
  written: Counter,
  endpoint: string,
  params?: QueryParams,
): Promise<FetchHit> {
  try {
    const result = await client.get(endpoint, params);
    if (result.fromCache) {
      return { ok: true, status: result.status, evidenceId: null, body: result.body, endpoint, planGate: false };
    }
    const saved = await ledger.record({
      endpoint: result.endpoint,
      params: result.params,
      fetchedAt: result.fetchedAt,
      httpStatus: result.status,
      bodyJson: result.rawText,
    });
    if (saved.inserted) written.count += 1;
    return { ok: true, status: result.status, evidenceId: saved.record.id, body: result.body, endpoint, planGate: false };
  } catch (err) {
    if (!(err instanceof CoinGeckoRequestError)) throw err;
    let evidenceId: string | null = null;
    if (err.bodyText) {
      const saved = await ledger.record({
        endpoint: err.endpoint,
        params: err.params,
        fetchedAt: err.fetchedAt,
        httpStatus: err.status,
        bodyJson: err.bodyText,
      });
      if (saved.inserted) written.count += 1;
      evidenceId = saved.record.id;
    }
    return { ok: false, status: err.status, evidenceId, body: null, endpoint, planGate: isPlanGateError(err) };
  }
}

function readPools(body: unknown, endpoint: string): PoolCandidate[] {
  try {
    return parsePoolList(body);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "unknown error";
    throw new Error(`Could not read pools from ${endpoint}: ${detail}`);
  }
}

async function fetchClass(options: {
  enabled: boolean;
  disabledNote: string;
  candidates: PoolCandidate[];
  client: CoinGeckoClient;
  ledger: EvidenceLedger;
  written: Counter;
  pathFor: (candidate: PoolCandidate) => string;
  params?: QueryParams;
}): Promise<ClassResult> {
  const empty = options.candidates.map(() => ({ evidenceId: null, body: null, status: null }));
  if (!options.enabled) {
    return { slots: empty, ok: 0, failed: 0, skipped: options.candidates.length, note: options.disabledNote };
  }
  if (options.candidates.length === 0) {
    return { slots: [], ok: 0, failed: 0, skipped: 0, note: "no candidates" };
  }

  const slots: Slot[] = [];
  let ok = 0;
  let failed = 0;
  let skipped = 0;
  let blocked = false;
  let note = "fetched";

  for (const candidate of options.candidates) {
    if (blocked) {
      skipped += 1;
      slots.push({ evidenceId: null, body: null, status: null });
      continue;
    }
    const hit = await fetchLogged(options.client, options.ledger, options.written, options.pathFor(candidate), options.params);
    slots.push({ evidenceId: hit.evidenceId, body: hit.body, status: hit.ok ? hit.status : hit.status });
    if (hit.ok) {
      ok += 1;
      continue;
    }
    failed += 1;
    if (hit.planGate) {
      blocked = true;
      note = "CoinGecko refused this endpoint for the current key; remaining tokens were not requested";
    } else {
      note = "some requests returned an error; the response is in the ledger";
    }
  }

  return { slots, ok, failed, skipped, note };
}
