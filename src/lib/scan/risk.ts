import { readNumber, readObserved } from "./json-path";

/**
 * Deterministic rules for one new Solana pool.
 *
 * Verdicts are only Watch, Caution, or Avoid. Nothing here says a token is
 * safe, and nothing here is a trade. Figures CoinGecko leaves unknown, or
 * marks as beta (honeypot on Solana, holder data), stay "unverifiable".
 *
 * Reason messages contain no digits. The observed value, when there is one,
 * is copied from the response so the memo verifier can find it again.
 */

export type Verdict = "Watch" | "Caution" | "Avoid";
export type ReasonLevel = "avoid" | "caution" | "unverifiable";

export interface Reason {
  code: string;
  level: ReasonLevel;
  /** No digits. Digits belong in `observed`, which is copied from the response. */
  message: string;
  evidenceId: string | null;
  jsonPath: string | null;
  observed: string | null;
}

export interface EvidenceBody {
  id: string;
  body: unknown;
}

export interface AssessInput {
  /** Clock used for pool age. */
  nowMs: number;
  /** Index of this pool inside the list response (`data[index]`). */
  poolIndex: number;
  pool: EvidenceBody;
  tokenInfo: EvidenceBody | null;
  topHolders: EvidenceBody | null;
  trades: EvidenceBody | null;
  ohlcv: EvidenceBody | null;
  /** Saved responses that give context but are not the path source, such as megafilter. */
  extraEvidenceIds?: string[];
}

export interface Snapshot {
  priceUsd: string | null;
  reserveInUsd: string | null;
  fdvUsd: string | null;
  volumeH24Usd: string | null;
}

export interface CitedFact {
  label: string;
  evidenceId: string;
  jsonPath: string;
  value: string;
}

export interface Assessment {
  verdict: Verdict;
  score: number;
  reasons: Reason[];
  snapshot: Snapshot;
  evidenceIds: string[];
  facts: CitedFact[];
}

const RESERVE_AVOID = 1_000;
const RESERVE_CAUTION = 10_000;
const AGE_CAUTION_MS = 30 * 60 * 1000;
const AGE_VOLUME_MS = 60 * 60 * 1000;
const VOLUME_QUIET = 500;
const TOP10_AVOID = 80;
const TOP10_CAUTION = 40;
const DEV_AVOID = 20;
const DEV_CAUTION = 10;
const GT_CAUTION = 50;
const HOLDERS_CAUTION = 50;
const SPIKE_M5 = 50;
const SPIKE_H1 = 80;
const THIN_FOR_SPIKE = 20_000;
const FEW_TRADERS = 5;
const ONE_SIDED_MIN = 10;
const OHLCV_DROP = 0.5;
const LARGEST_HOLDER_CAUTION = 40;

const CRITICAL_UNKNOWN = new Set(["token_info_missing", "mint_authority_unknown", "freeze_authority_unknown"]);

const POOL_WALLET = /pool|amm|raydium|orca|meteora|pump\.fun|burn|liquidity|vault|bonding/i;

export function assessCandidate(input: AssessInput): Assessment {
  const reasons: Reason[] = [];
  const index = input.poolIndex;
  const pool = input.pool;

  const reservePath = attr(index, "reserve_in_usd");
  const reserveText = readObserved(pool.body, reservePath);
  const reserve = numberOrNull(reserveText);
  if (reserveText === null || reserve === null) {
    cite(reasons, {
      code: "reserve_unusable",
      level: "unverifiable",
      message: "The reserve figure is missing or not usable.",
      evidenceId: pool.id,
      jsonPath: reserveText === null ? null : reservePath,
      observed: reserveText,
    });
  } else if (reserve < RESERVE_AVOID) {
    cite(reasons, {
      code: "reserve_very_thin",
      level: "avoid",
      message: "Liquidity is very thin.",
      evidenceId: pool.id,
      jsonPath: reservePath,
      observed: reserveText,
    });
  } else if (reserve < RESERVE_CAUTION) {
    cite(reasons, {
      code: "reserve_thin",
      level: "caution",
      message: "Liquidity is thin.",
      evidenceId: pool.id,
      jsonPath: reservePath,
      observed: reserveText,
    });
  }

  const createdPath = attr(index, "pool_created_at");
  const createdText = readObserved(pool.body, createdPath);
  const createdMs = createdText ? Date.parse(createdText) : Number.NaN;
  const ageMs = Number.isFinite(createdMs) ? input.nowMs - createdMs : null;
  if (ageMs === null) {
    cite(reasons, {
      code: "pool_age_unknown",
      level: "unverifiable",
      message: "Pool creation time was not in the response.",
      evidenceId: pool.id,
      jsonPath: null,
      observed: null,
    });
  } else if (ageMs < AGE_CAUTION_MS) {
    cite(reasons, {
      code: "pool_very_new",
      level: "caution",
      message: "The pool was created very recently.",
      evidenceId: pool.id,
      jsonPath: createdPath,
      observed: createdText,
    });
  }

  const volumePath = attr(index, "volume_usd.h24");
  const volumeText = readObserved(pool.body, volumePath);
  const volume = numberOrNull(volumeText);
  if (volume !== null && ageMs !== null && ageMs >= AGE_VOLUME_MS && volume < VOLUME_QUIET) {
    cite(reasons, {
      code: "volume_quiet",
      level: "caution",
      message: "Almost no volume is recorded for the day window.",
      evidenceId: pool.id,
      jsonPath: volumePath,
      observed: volumeText,
    });
  }

  const spike = sharpMove(pool.body, index);
  if (spike && (reserve === null || reserve < THIN_FOR_SPIKE)) {
    cite(reasons, {
      code: "sharp_move_thin_book",
      level: "caution",
      message: "A sharp price change showed up on a thin or unknown book.",
      evidenceId: pool.id,
      jsonPath: spike.path,
      observed: spike.observed,
    });
  }

  addTradeWindowReasons(reasons, pool, index, ageMs);
  addTokenInfoReasons(reasons, input.tokenInfo);
  addTopHolderReasons(reasons, input.tokenInfo, input.topHolders);
  addTradeListReasons(reasons, input.trades, pool.body, index);
  addOhlcvReasons(reasons, input.ohlcv, reserve);

  const verdict = decideVerdict(reasons);
  const evidenceIds = uniqueIds([
    pool.id,
    input.tokenInfo?.id,
    input.topHolders?.id,
    input.trades?.id,
    input.ohlcv?.id,
    ...(input.extraEvidenceIds ?? []),
  ]);

  return {
    verdict,
    score: scoreFromReasons(reasons),
    reasons,
    snapshot: {
      priceUsd: readObserved(pool.body, attr(index, "base_token_price_usd")),
      reserveInUsd: reserveText,
      fdvUsd: readObserved(pool.body, attr(index, "fdv_usd")),
      volumeH24Usd: volumeText,
    },
    evidenceIds,
    facts: factsFrom(reasons, pool, index),
  };
}

export function decideVerdict(reasons: Reason[]): Verdict {
  if (reasons.some((reason) => reason.level === "avoid")) return "Avoid";
  if (reasons.some((reason) => reason.level === "caution")) return "Caution";
  if (reasons.some((reason) => reason.level === "unverifiable" && CRITICAL_UNKNOWN.has(reason.code))) {
    return "Caution";
  }
  return "Watch";
}

export function scoreFromReasons(reasons: Reason[]): number {
  let score = 100;
  for (const reason of reasons) {
    if (reason.level === "avoid") score -= 40;
    else if (reason.level === "caution") score -= 15;
    else if (CRITICAL_UNKNOWN.has(reason.code)) score -= 10;
  }
  return Math.max(0, Math.min(100, score));
}

function addTradeWindowReasons(reasons: Reason[], pool: EvidenceBody, index: number, ageMs: number | null): void {
  const uniquePath = attr(index, "transactions.h1.unique_traders");
  const uniqueText = readObserved(pool.body, uniquePath);
  const unique = numberOrNull(uniqueText);
  if (unique !== null && ageMs !== null && ageMs >= AGE_CAUTION_MS && unique < FEW_TRADERS) {
    cite(reasons, {
      code: "few_unique_traders",
      level: "caution",
      message: "The hour window shows very few unique traders.",
      evidenceId: pool.id,
      jsonPath: uniquePath,
      observed: uniqueText,
    });
  }

  const buysPath = attr(index, "transactions.h1.buys");
  const sellsPath = attr(index, "transactions.h1.sells");
  const buys = readNumber(pool.body, buysPath);
  const sells = readNumber(pool.body, sellsPath);
  if (buys === null || sells === null) return;
  const total = buys + sells;
  if (total < ONE_SIDED_MIN) return;
  if (buys === 0 || sells === 0) {
    const sidePath = sells === 0 ? sellsPath : buysPath;
    cite(reasons, {
      code: "one_sided_window",
      level: "caution",
      message: "Buys and sells in the hour window are one-sided.",
      evidenceId: pool.id,
      jsonPath: sidePath,
      observed: readObserved(pool.body, sidePath),
    });
  }
}

function addTokenInfoReasons(reasons: Reason[], tokenInfo: EvidenceBody | null): void {
  if (!tokenInfo) {
    cite(reasons, {
      code: "token_info_missing",
      level: "unverifiable",
      message: "Token security data was not available, so mint and freeze authority were not checked.",
      evidenceId: null,
      jsonPath: null,
      observed: null,
    });
    return;
  }

  const root = "data.attributes";
  addAuthority(reasons, tokenInfo, `${root}.mint_authority`, "mint_authority", "Mint authority is still enabled.", "Mint authority was not in the response.");
  addAuthority(reasons, tokenInfo, `${root}.freeze_authority`, "freeze_authority", "Freeze authority is still enabled.", "Freeze authority was not in the response.");

  const honeypotPath = `${root}.is_honeypot`;
  const honeypot = readObserved(tokenInfo.body, honeypotPath);
  if (honeypot === "true") {
    cite(reasons, {
      code: "honeypot",
      level: "avoid",
      message: "CoinGecko marks this token as a honeypot.",
      evidenceId: tokenInfo.id,
      jsonPath: honeypotPath,
      observed: honeypot,
    });
  } else {
    // "unknown" is the Solana value. Missing is the same: do not treat it as clear.
    cite(reasons, {
      code: "honeypot_unverifiable",
      level: "unverifiable",
      message: "Honeypot status is unverifiable. CoinGecko does not confirm it for this token.",
      evidenceId: tokenInfo.id,
      jsonPath: honeypot ? honeypotPath : null,
      observed: honeypot,
    });
  }

  const gtPath = `${root}.gt_score`;
  const gtText = readObserved(tokenInfo.body, gtPath);
  const gt = numberOrNull(gtText);
  if (gt === null) {
    cite(reasons, {
      code: "gt_score_missing",
      level: "unverifiable",
      message: "GT score was not in the response.",
      evidenceId: tokenInfo.id,
      jsonPath: null,
      observed: null,
    });
  } else if (gt < GT_CAUTION) {
    cite(reasons, {
      code: "gt_score_low",
      level: "caution",
      message: "GT score is low.",
      evidenceId: tokenInfo.id,
      jsonPath: gtPath,
      observed: gtText,
    });
  }

  const holdersPath = `${root}.holders.count`;
  const holdersText = readObserved(tokenInfo.body, holdersPath);
  const holders = numberOrNull(holdersText);
  if (holders === null) {
    cite(reasons, {
      code: "holder_count_missing",
      level: "unverifiable",
      message: "Holder count was not in the response. Holder data is in beta.",
      evidenceId: tokenInfo.id,
      jsonPath: null,
      observed: null,
    });
  } else if (holders < HOLDERS_CAUTION) {
    cite(reasons, {
      code: "holder_count_low",
      level: "caution",
      message: "Holder count is low. Holder data is in beta.",
      evidenceId: tokenInfo.id,
      jsonPath: holdersPath,
      observed: holdersText,
    });
  }

  const top10Path = `${root}.holders.distribution_percentage.top_10`;
  const top10Text = readObserved(tokenInfo.body, top10Path);
  const top10 = numberOrNull(top10Text);
  if (top10 === null) {
    cite(reasons, {
      code: "top10_missing",
      level: "unverifiable",
      message: "Holder distribution was not in the response. Holder data is in beta and includes every wallet type.",
      evidenceId: tokenInfo.id,
      jsonPath: null,
      observed: null,
    });
  } else if (top10 > TOP10_AVOID) {
    cite(reasons, {
      code: "top10_extreme",
      level: "avoid",
      message: "Holder distribution is extremely concentrated. The figure includes pool and exchange wallets.",
      evidenceId: tokenInfo.id,
      jsonPath: top10Path,
      observed: top10Text,
    });
  } else if (top10 > TOP10_CAUTION) {
    cite(reasons, {
      code: "top10_high",
      level: "caution",
      message: "Holder distribution is concentrated. The figure includes pool and exchange wallets.",
      evidenceId: tokenInfo.id,
      jsonPath: top10Path,
      observed: top10Text,
    });
  }

  const devPath = `${root}.developer_holding_percentage`;
  const devText = readObserved(tokenInfo.body, devPath);
  const dev = numberOrNull(devText);
  if (dev === null) {
    cite(reasons, {
      code: "dev_holding_missing",
      level: "unverifiable",
      message: "Developer holding was not in the response.",
      evidenceId: tokenInfo.id,
      jsonPath: null,
      observed: null,
    });
  } else if (dev > DEV_AVOID) {
    cite(reasons, {
      code: "dev_holding_extreme",
      level: "avoid",
      message: "Developer holding is very high.",
      evidenceId: tokenInfo.id,
      jsonPath: devPath,
      observed: devText,
    });
  } else if (dev > DEV_CAUTION) {
    cite(reasons, {
      code: "dev_holding_high",
      level: "caution",
      message: "Developer holding is elevated.",
      evidenceId: tokenInfo.id,
      jsonPath: devPath,
      observed: devText,
    });
  }

  const nsfw = readObserved(tokenInfo.body, `${root}.is_nsfw`);
  if (nsfw === "true") {
    cite(reasons, {
      code: "nsfw",
      level: "caution",
      message: "CoinGecko flags the name or symbol as adult content.",
      evidenceId: tokenInfo.id,
      jsonPath: `${root}.is_nsfw`,
      observed: nsfw,
    });
  }

  const completed = readObserved(tokenInfo.body, `${root}.launchpad_details.completed`);
  const graduation = readNumber(tokenInfo.body, `${root}.launchpad_details.graduation_percentage`);
  if (completed === "false" || (graduation !== null && graduation < 100 && completed !== "true")) {
    cite(reasons, {
      code: "launchpad_incomplete",
      level: "caution",
      message: "The token is still on a launchpad bonding curve.",
      evidenceId: tokenInfo.id,
      jsonPath: completed ? `${root}.launchpad_details.completed` : `${root}.launchpad_details.graduation_percentage`,
      observed: completed ?? readObserved(tokenInfo.body, `${root}.launchpad_details.graduation_percentage`),
    });
  }
}

function addAuthority(
  reasons: Reason[],
  tokenInfo: EvidenceBody,
  path: string,
  code: string,
  enabledMessage: string,
  missingMessage: string,
): void {
  const observed = readObserved(tokenInfo.body, path);
  if (observed === "yes" || observed === "true") {
    cite(reasons, {
      code: `${code}_enabled`,
      level: "avoid",
      message: enabledMessage,
      evidenceId: tokenInfo.id,
      jsonPath: path,
      observed,
    });
    return;
  }
  if (observed === "no" || observed === "false") return;
  cite(reasons, {
    code: `${code}_unknown`,
    level: "unverifiable",
    message: missingMessage,
    evidenceId: tokenInfo.id,
    jsonPath: observed ? path : null,
    observed,
  });
}

function addTopHolderReasons(reasons: Reason[], tokenInfo: EvidenceBody | null, topHolders: EvidenceBody | null): void {
  const distributionKnown = tokenInfo
    ? readNumber(tokenInfo.body, "data.attributes.holders.distribution_percentage.top_10") !== null
    : false;
  if (!topHolders) {
    if (!distributionKnown) {
      cite(reasons, {
        code: "top_holders_missing",
        level: "unverifiable",
        message: "The top holder list was not available. That endpoint is in beta.",
        evidenceId: null,
        jsonPath: null,
        observed: null,
      });
    }
    return;
  }

  if (distributionKnown) return;

  const path = "data.attributes.holders[0].percentage";
  const label = readObserved(topHolders.body, "data.attributes.holders[0].label");
  const observed = readObserved(topHolders.body, path);
  const percentage = numberOrNull(observed);
  if (percentage === null) {
    cite(reasons, {
      code: "top_holders_empty",
      level: "unverifiable",
      message: "The top holder list did not include a share. Holder data is in beta.",
      evidenceId: topHolders.id,
      jsonPath: null,
      observed: null,
    });
    return;
  }
  if (label && POOL_WALLET.test(label)) return;
  if (percentage > LARGEST_HOLDER_CAUTION) {
    cite(reasons, {
      code: "largest_holder_high",
      level: "caution",
      message: "The largest holder share is high. Holder labels are incomplete, so this may include a pool wallet.",
      evidenceId: topHolders.id,
      jsonPath: path,
      observed,
    });
  }
}

function addTradeListReasons(reasons: Reason[], trades: EvidenceBody | null, poolBody: unknown, index: number): void {
  const windowKnown = readNumber(poolBody, attr(index, "transactions.h1.buys")) !== null;
  if (!trades) {
    if (!windowKnown) {
      cite(reasons, {
        code: "trades_missing",
        level: "unverifiable",
        message: "Recent trades were not available.",
        evidenceId: null,
        jsonPath: null,
        observed: null,
      });
    }
    return;
  }
  if (windowKnown) return;

  const rows = valueList(trades.body);
  let buys = 0;
  let sells = 0;
  const addresses = new Set<string>();
  for (const row of rows) {
    const kind = typeof row.kind === "string" ? row.kind : "";
    if (kind === "buy") buys += 1;
    else if (kind === "sell") sells += 1;
    if (typeof row.from === "string" && row.from) addresses.add(row.from);
  }
  const total = buys + sells;
  if (total >= ONE_SIDED_MIN && (buys === 0 || sells === 0)) {
    cite(reasons, {
      code: "trades_one_sided",
      level: "caution",
      message: "Recent trades in the saved response are one-sided.",
      evidenceId: trades.id,
      jsonPath: "data[0].attributes.kind",
      observed: readObserved(trades.body, "data[0].attributes.kind"),
    });
  }
  if (total >= ONE_SIDED_MIN && addresses.size > 0 && addresses.size < FEW_TRADERS) {
    cite(reasons, {
      code: "trades_few_addresses",
      level: "caution",
      message: "Recent trades come from very few addresses.",
      evidenceId: trades.id,
      jsonPath: "data[0].attributes.tx_from_address",
      observed: readObserved(trades.body, "data[0].attributes.tx_from_address"),
    });
  }
}

function addOhlcvReasons(reasons: Reason[], ohlcv: EvidenceBody | null, reserve: number | null): void {
  if (!ohlcv) {
    cite(reasons, {
      code: "ohlcv_missing",
      level: "unverifiable",
      message: "Price candles were not available.",
      evidenceId: null,
      jsonPath: null,
      observed: null,
    });
    return;
  }
  const list = readCandleCloses(ohlcv.body);
  if (list.length < 2) return;
  const oldest = list[0];
  const newest = list[list.length - 1];
  if (oldest.close <= 0) return;
  if (newest.close <= oldest.close * OHLCV_DROP && (reserve === null || reserve < THIN_FOR_SPIKE)) {
    cite(reasons, {
      code: "ohlcv_drop",
      level: "caution",
      message: "The candle window shows a large drop on a thin or unknown book.",
      evidenceId: ohlcv.id,
      jsonPath: `data.attributes.ohlcv_list[${newest.index}][4]`,
      observed: newest.raw,
    });
  }
}

function factsFrom(reasons: Reason[], pool: EvidenceBody, index: number): CitedFact[] {
  const facts: CitedFact[] = [];
  const snapshotPaths: Array<[string, string]> = [
    ["Base token price in USD", attr(index, "base_token_price_usd")],
    ["Reserve in USD", attr(index, "reserve_in_usd")],
    ["Fully diluted value in USD", attr(index, "fdv_usd")],
    ["Volume over the day window in USD", attr(index, "volume_usd.h24")],
  ];
  for (const [label, path] of snapshotPaths) {
    const value = readObserved(pool.body, path);
    if (value === null) continue;
    facts.push({ label, evidenceId: pool.id, jsonPath: path, value });
  }
  for (const reason of reasons) {
    if (!reason.evidenceId || !reason.jsonPath || reason.observed === null) continue;
    if (facts.some((fact) => fact.evidenceId === reason.evidenceId && fact.jsonPath === reason.jsonPath)) continue;
    facts.push({
      label: reason.message,
      evidenceId: reason.evidenceId,
      jsonPath: reason.jsonPath,
      value: reason.observed,
    });
  }
  return facts;
}

function sharpMove(body: unknown, index: number): { path: string; observed: string } | null {
  const m5Path = attr(index, "price_change_percentage.m5");
  const h1Path = attr(index, "price_change_percentage.h1");
  const m5 = readNumber(body, m5Path);
  const h1 = readNumber(body, h1Path);
  if (m5 !== null && Math.abs(m5) >= SPIKE_M5) {
    return { path: m5Path, observed: readObserved(body, m5Path) ?? String(m5) };
  }
  if (h1 !== null && Math.abs(h1) >= SPIKE_H1) {
    return { path: h1Path, observed: readObserved(body, h1Path) ?? String(h1) };
  }
  return null;
}

interface CandleClose {
  index: number;
  time: number;
  close: number;
  raw: string;
}

function readCandleCloses(body: unknown): CandleClose[] {
  const list = valueAt(body, "data", "attributes", "ohlcv_list");
  if (!Array.isArray(list)) return [];
  const candles: CandleClose[] = [];
  list.forEach((row, index) => {
    if (!Array.isArray(row) || row.length < 5) return;
    const time = typeof row[0] === "number" ? row[0] : Number(row[0]);
    const close = typeof row[4] === "number" ? row[4] : Number(row[4]);
    if (!Number.isFinite(time) || !Number.isFinite(close)) return;
    candles.push({ index, time, close, raw: JSON.stringify(row[4]) });
  });
  candles.sort((a, b) => a.time - b.time);
  return candles;
}

function valueList(body: unknown): Array<{ kind?: unknown; from?: unknown }> {
  const data = valueAt(body, "data");
  if (!Array.isArray(data)) return [];
  return data.map((item) => {
    const attributes = item && typeof item === "object" ? (item as { attributes?: unknown }).attributes : null;
    const record = attributes && typeof attributes === "object" ? (attributes as Record<string, unknown>) : {};
    return { kind: record.kind, from: record.tx_from_address };
  });
}

function valueAt(body: unknown, ...keys: string[]): unknown {
  let current: unknown = body;
  for (const key of keys) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function cite(reasons: Reason[], reason: Reason): void {
  if (/\d/.test(reason.message)) {
    throw new Error(`A reason message contains a digit (${reason.code}). Put figures in observed instead.`);
  }
  reasons.push(reason);
}

function attr(index: number, suffix: string): string {
  return `data[${index}].attributes.${suffix}`;
}

function numberOrNull(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function uniqueIds(ids: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
