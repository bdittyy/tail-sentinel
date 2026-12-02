/**
 * Builds the committed demo snapshot from captured CoinGecko bodies.
 * No API keys. Run with: npx tsx scripts/build-demo-snapshot.ts
 *
 * The Caution call uses the captured bodies unchanged.
 * Avoid sets mint authority to "yes" on a copy of the token-info example.
 * Watch uses a copy of the captured pool with healthier figures and a copy of
 * token info whose developer holding is "1", so the feed can show every verdict.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { evidenceId, sha256, type EvidenceRecord, type StoredCall } from "../src/lib/ledger/ledger.js";
import { templateMemo } from "../src/lib/scan/memo.js";
import { assessCandidate, type EvidenceBody } from "../src/lib/scan/risk.js";
import { verifyMemo } from "../src/lib/scan/verify.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = join(root, "src/lib/fixtures");
const fetchedAt = "2026-12-02T22:00:00.000Z";

const livePool = JSON.parse(readFileSync(join(fixtureDir, "solana-new-pool.json"), "utf8")) as {
  data: Array<{ attributes: Record<string, unknown>; relationships: { base_token: { data: { id: string } } } }>;
  included: Array<{ id: string; type: string; attributes?: { address?: string; symbol?: string } }>;
};
const tokenInfo = JSON.parse(readFileSync(join(fixtureDir, "token-info.example.json"), "utf8")) as {
  data: { attributes: Record<string, unknown> };
};
const holders = JSON.parse(readFileSync(join(fixtureDir, "top-holders.example.json"), "utf8"));
const trades = JSON.parse(readFileSync(join(fixtureDir, "pool-trades.example.json"), "utf8"));
const ohlcv = JSON.parse(readFileSync(join(fixtureDir, "pool-ohlcv.example.json"), "utf8"));

const baseRel = livePool.data[0]?.relationships.base_token.data.id ?? "";
const baseToken = livePool.included.find((item) => item.id === baseRel);
const realMint = baseToken?.attributes?.address ?? "unknown-mint";
const realSymbol = baseToken?.attributes?.symbol ?? null;
const realPool = String(livePool.data[0]?.attributes.address ?? "");
const realName = typeof livePool.data[0]?.attributes.name === "string" ? livePool.data[0].attributes.name : null;

const records: EvidenceRecord[] = [];

function remember(endpoint: string, params: Record<string, string>, body: unknown): EvidenceBody {
  const bodyJson = JSON.stringify(body);
  const id = evidenceId({
    endpoint,
    paramsJson: JSON.stringify(params),
    fetchedAt,
    httpStatus: 200,
    bodyJson,
  });
  records.push({
    id,
    contentHash: sha256(bodyJson),
    endpoint,
    params,
    fetchedAt,
    httpStatus: 200,
    bodyJson,
  });
  return { id, body };
}

function grade(input: {
  scannedAt: string;
  poolAddress: string;
  mint: string;
  symbol: string | null;
  poolName: string | null;
  pool: EvidenceBody;
  tokenInfo: EvidenceBody;
  topHolders: EvidenceBody;
  trades: EvidenceBody;
  ohlcv: EvidenceBody;
  nowMs: number;
}): StoredCall {
  const assessed = assessCandidate({
    nowMs: input.nowMs,
    poolIndex: 0,
    pool: input.pool,
    tokenInfo: input.tokenInfo,
    topHolders: input.topHolders,
    trades: input.trades,
    ohlcv: input.ohlcv,
  });
  const bodies = new Map<string, string>(
    [input.pool, input.tokenInfo, input.topHolders, input.trades, input.ohlcv].map((item) => [
      item.id,
      JSON.stringify(item.body),
    ]),
  );
  const draft = templateMemo({ verdict: assessed.verdict, reasons: assessed.reasons, facts: assessed.facts });
  const verification = verifyMemo(draft, assessed.verdict, (id) => bodies.get(id) ?? null);
  if (verification.stats.dropped !== 0) {
    throw new Error(`Demo memo dropped claims for ${input.poolAddress}: ${JSON.stringify(verification.dropped)}`);
  }
  return {
    id: sha256(["solana", input.poolAddress, input.mint, input.scannedAt].join("\n")),
    scannedAt: input.scannedAt,
    network: "solana",
    poolAddress: input.poolAddress,
    baseTokenAddress: input.mint,
    baseTokenSymbol: input.symbol,
    poolName: input.poolName,
    verdict: assessed.verdict,
    score: assessed.score,
    reasonsJson: JSON.stringify(assessed.reasons),
    priceUsd: assessed.snapshot.priceUsd,
    reserveInUsd: assessed.snapshot.reserveInUsd,
    fdvUsd: assessed.snapshot.fdvUsd,
    volumeH24Usd: assessed.snapshot.volumeH24Usd,
    evidenceIdsJson: JSON.stringify(assessed.evidenceIds),
    gradeDue1h: plusHours(input.scannedAt, 1),
    gradeDue6h: plusHours(input.scannedAt, 6),
    gradeDue24h: plusHours(input.scannedAt, 24),
    memoText: verification.publishedText,
    memoSource: "template",
    verificationJson: JSON.stringify({ ...verification.stats, kept: verification.kept }),
  };
}

const sharedHolders = remember("/onchain/networks/solana/tokens/demo/top_holders", { holders: "max" }, holders);
const sharedTrades = remember("/onchain/networks/solana/pools/demo/trades", {}, trades);
const sharedOhlcv = remember(
  "/onchain/networks/solana/pools/demo/ohlcv/minute",
  { aggregate: "5", limit: "12", currency: "usd", token: "base" },
  ohlcv,
);
const realPoolEvidence = remember(
  "/onchain/networks/solana/new_pools",
  { include: "base_token,quote_token,dex", page: "1" },
  livePool,
);
const realInfo = remember("/onchain/networks/solana/tokens/real/info", {}, tokenInfo);

const avoidInfoBody = structuredClone(tokenInfo);
avoidInfoBody.data.attributes.mint_authority = "yes";
const avoidInfo = remember("/onchain/networks/solana/tokens/avoid/info", {}, avoidInfoBody);

const watchPool = structuredClone(livePool);
const watchAttributes = watchPool.data[0]?.attributes;
if (!watchAttributes) throw new Error("Captured pool is missing attributes.");
watchAttributes.pool_created_at = "2026-12-01T12:00:00Z";
watchAttributes.reserve_in_usd = "84000.50";
watchAttributes.base_token_price_usd = "0.42";
watchAttributes.fdv_usd = "420000";
watchAttributes.volume_usd = { h24: "250000.12" };
watchAttributes.price_change_percentage = { m5: "1.2", h1: "3.4" };
watchAttributes.transactions = { h1: { buys: 40, sells: 36, buyers: 30, sellers: 28, unique_traders: 58 } };
watchAttributes.address = `${realPool}watch`;
watchAttributes.name = realName ? `${realName} watch` : "Watch pool";
const watchPoolEvidence = remember("/onchain/networks/solana/new_pools", { page: "watch" }, watchPool);
const watchInfoBody = structuredClone(tokenInfo);
watchInfoBody.data.attributes.developer_holding_percentage = "1";
watchInfoBody.data.attributes.gt_score = 80;
watchInfoBody.data.attributes.mint_authority = "no";
watchInfoBody.data.attributes.freeze_authority = "no";
watchInfoBody.data.attributes.is_honeypot = "unknown";
watchInfoBody.data.attributes.is_nsfw = false;
watchInfoBody.data.attributes.holders = { count: 1800, distribution_percentage: { top_10: "12.4" } };
watchInfoBody.data.attributes.launchpad_details = { completed: true, graduation_percentage: 100 };
const watchInfo = remember("/onchain/networks/solana/tokens/watch/info", {}, watchInfoBody);

const nowMs = Date.parse("2026-12-02T22:00:00.000Z");
const calls = [
  grade({
    scannedAt: "2026-12-02T22:10:00.000Z",
    poolAddress: realPool,
    mint: realMint,
    symbol: realSymbol,
    poolName: realName,
    pool: realPoolEvidence,
    tokenInfo: realInfo,
    topHolders: sharedHolders,
    trades: sharedTrades,
    ohlcv: sharedOhlcv,
    nowMs,
  }),
  grade({
    scannedAt: "2026-12-02T22:05:00.000Z",
    poolAddress: String(watchAttributes.address),
    mint: realMint,
    symbol: realSymbol,
    poolName: String(watchAttributes.name),
    pool: watchPoolEvidence,
    tokenInfo: watchInfo,
    topHolders: sharedHolders,
    trades: sharedTrades,
    ohlcv: sharedOhlcv,
    nowMs,
  }),
  grade({
    scannedAt: "2026-12-02T22:00:00.000Z",
    poolAddress: realPool,
    mint: realMint,
    symbol: realSymbol,
    poolName: realName,
    pool: realPoolEvidence,
    tokenInfo: avoidInfo,
    topHolders: sharedHolders,
    trades: sharedTrades,
    ohlcv: sharedOhlcv,
    nowMs,
  }),
];

const out = {
  note: "Generated by scripts/build-demo-snapshot.ts from committed CoinGecko responses. No secrets. The Caution call is unmodified captured data. Watch and Avoid reuse it with one field changed so the feed can show every verdict; the receipt shows that field.",
  calls,
  evidence: records,
};
const destination = join(fixtureDir, "demo-snapshot.json");
writeFileSync(destination, JSON.stringify(out));
for (const call of calls) {
  console.log(call.verdict, call.score, call.id, call.poolName);
}

function plusHours(iso: string, hours: number): string {
  return new Date(Date.parse(iso) + hours * 60 * 60 * 1000).toISOString();
}
