import { createClient, type Row } from "@libsql/client";

import { CoinGeckoRequestError, createCoinGeckoClient, isPlanGateError } from "../src/lib/coingecko/client.js";
import { poolByAddressPath } from "../src/lib/coingecko/paths.js";
import { ledgerPersistenceLabel, readConfig } from "../src/lib/config.js";
import { loadDotEnv } from "../src/lib/env.js";
import { dueHorizons, gradeOutcome, percentChange, type Horizon } from "../src/lib/grade/outcome.js";
import { openLedger, rowToCall, type StoredCall } from "../src/lib/ledger/ledger.js";
import { readObserved } from "../src/lib/scan/json-path.js";

/**
 * Grade calls whose 1h, 6h, or 24h check is due.
 * In CI, missing Turso settings fail before any request, same as the scanner.
 */
async function main(): Promise<void> {
  loadDotEnv();
  const config = readConfig();
  const nowIso = new Date().toISOString();
  const client = createCoinGeckoClient({
    demoApiKey: config.demoApiKey,
    proApiKey: config.proApiKey,
    minIntervalMs: config.minIntervalMs,
    cacheTtlMs: config.cacheTtlMs,
    maxRetries: config.maxRetries,
  });
  console.error(`Tail Sentinel grade starting (tier: ${client.tier})`);
  console.error(ledgerPersistenceLabel(config.databaseUrl));

  const ledger = await openLedger({
    url: config.databaseUrl,
    authToken: config.databaseAuthToken,
  });

  let graded = 0;
  let correct = 0;
  let incorrect = 0;
  let unavailable = 0;
  let evidenceRows = 0;
  let planGate = false;

  try {
    const calls = await listCalls(config.databaseUrl, config.databaseAuthToken);
    const done = await gradedHorizons(config.databaseUrl, config.databaseAuthToken);
    const work: Array<{ call: StoredCall; horizon: Horizon }> = [];
    for (const call of calls) {
      for (const horizon of dueHorizons(call, nowIso, done.get(call.id) ?? [])) {
        work.push({ call, horizon });
      }
    }

    const byPool = new Map<string, typeof work>();
    for (const item of work) {
      const list = byPool.get(item.call.poolAddress) ?? [];
      list.push(item);
      byPool.set(item.call.poolAddress, list);
    }

    for (const [poolAddress, items] of byPool) {
      let priceUsd: string | null = null;
      let reserveInUsd: string | null = null;
      let evidenceId: string | null = null;

      if (!planGate) {
        const network = items[0]?.call.network ?? config.solanaNetwork;
        const fetched = await fetchPool(client, ledger, network, poolAddress);
        if (fetched.planGate) planGate = true;
        if (fetched.inserted) evidenceRows += 1;
        evidenceId = fetched.evidenceId;
        if (fetched.ok) {
          const quote = quoteFromBody(fetched.body);
          priceUsd = quote.priceUsd;
          reserveInUsd = quote.reserveInUsd;
        }
      }

      for (const item of items) {
        const pctPrice = percentChange(item.call.priceUsd, priceUsd);
        const pctLiquidity = percentChange(item.call.reserveInUsd, reserveInUsd);
        const outcome = gradeOutcome(item.call.verdict, pctPrice, pctLiquidity);
        await insertGrade(config.databaseUrl, config.databaseAuthToken, {
          callId: item.call.id,
          horizon: item.horizon,
          gradedAt: nowIso,
          priceUsd,
          reserveInUsd,
          pctChangePrice: pctPrice,
          pctChangeLiquidity: pctLiquidity,
          outcome,
          evidenceId,
        });
        graded += 1;
        if (outcome === "correct") correct += 1;
        else if (outcome === "incorrect") incorrect += 1;
        else unavailable += 1;
      }
    }

    console.log(
      [
        "Tail Sentinel grade complete",
        `tier: ${client.tier}`,
        `due: ${work.length}`,
        `graded: ${graded}`,
        `correct: ${correct}`,
        `incorrect: ${incorrect}`,
        `unavailable: ${unavailable}`,
        `ledger rows written: ${evidenceRows}`,
        work.length === 0
          ? "note: nothing was due"
          : planGate
            ? "note: CoinGecko refused pool lookup for this tier. Horizons were marked unavailable."
            : "note: each pool lookup was stored in the evidence ledger",
        ledgerPersistenceLabel(config.databaseUrl),
        "Not financial advice. Tail Sentinel does not trade.",
        "Data by CoinGecko API",
      ].join("\n"),
    );
  } finally {
    ledger.close();
  }
}

async function fetchPool(
  client: ReturnType<typeof createCoinGeckoClient>,
  ledger: Awaited<ReturnType<typeof openLedger>>,
  network: string,
  poolAddress: string,
): Promise<{ ok: boolean; body: unknown; evidenceId: string | null; inserted: boolean; planGate: boolean }> {
  const endpoint = poolByAddressPath(network, poolAddress);
  try {
    const result = await client.get(endpoint);
    const saved = await ledger.record({
      endpoint: result.endpoint,
      params: result.params,
      fetchedAt: result.fetchedAt,
      httpStatus: result.status,
      bodyJson: result.rawText,
    });
    return { ok: true, body: result.body, evidenceId: saved.record.id, inserted: saved.inserted, planGate: false };
  } catch (err) {
    if (!(err instanceof CoinGeckoRequestError)) throw err;
    let evidenceId: string | null = null;
    let inserted = false;
    if (err.bodyText) {
      const saved = await ledger.record({
        endpoint: err.endpoint,
        params: err.params,
        fetchedAt: err.fetchedAt,
        httpStatus: err.status,
        bodyJson: err.bodyText,
      });
      evidenceId = saved.record.id;
      inserted = saved.inserted;
    }
    return { ok: false, body: null, evidenceId, inserted, planGate: isPlanGateError(err) };
  }
}

function quoteFromBody(body: unknown): { priceUsd: string | null; reserveInUsd: string | null } {
  return {
    priceUsd: readObserved(body, "data.attributes.base_token_price_usd") ?? readObserved(body, "data[0].attributes.base_token_price_usd"),
    reserveInUsd: readObserved(body, "data.attributes.reserve_in_usd") ?? readObserved(body, "data[0].attributes.reserve_in_usd"),
  };
}

async function insertGrade(
  url: string,
  token: string | undefined,
  grade: {
    callId: string;
    horizon: string;
    gradedAt: string;
    priceUsd: string | null;
    reserveInUsd: string | null;
    pctChangePrice: number | null;
    pctChangeLiquidity: number | null;
    outcome: string;
    evidenceId: string | null;
  },
): Promise<void> {
  const db = createClient({ url, authToken: token });
  try {
    await db.execute({
      sql: `INSERT OR IGNORE INTO grades (
        call_id, horizon, graded_at, price_usd, reserve_in_usd, pct_change_price, pct_change_liquidity, outcome, evidence_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        grade.callId,
        grade.horizon,
        grade.gradedAt,
        grade.priceUsd,
        grade.reserveInUsd,
        grade.pctChangePrice,
        grade.pctChangeLiquidity,
        grade.outcome,
        grade.evidenceId,
      ],
    });
  } finally {
    db.close();
  }
}

async function listCalls(url: string, token?: string): Promise<StoredCall[]> {
  const db = createClient({ url, authToken: token });
  try {
    const result = await db.execute(
      `SELECT id, scanned_at, network, pool_address, base_token_address, base_token_symbol, pool_name,
              verdict, score, reasons_json, price_usd, reserve_in_usd, fdv_usd, volume_h24_usd,
              evidence_ids_json, grade_due_1h, grade_due_6h, grade_due_24h, memo_text, memo_source, verification_json
       FROM calls`,
    );
    return result.rows.map((row: Row) => rowToCall(row));
  } finally {
    db.close();
  }
}

async function gradedHorizons(url: string, token?: string): Promise<Map<string, string[]>> {
  const db = createClient({ url, authToken: token });
  try {
    const result = await db.execute("SELECT call_id, horizon FROM grades");
    const map = new Map<string, string[]>();
    for (const row of result.rows) {
      const id = String(row.call_id);
      const list = map.get(id) ?? [];
      list.push(String(row.horizon));
      map.set(id, list);
    }
    return map;
  } finally {
    db.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exitCode = 1;
});
