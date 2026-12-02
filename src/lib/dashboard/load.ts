import { cache } from "react";

import { createClient, type Client, type Row } from "@libsql/client";
import snapshotJson from "../fixtures/demo-snapshot.json";
import type { StoredGrade } from "../grade/types";
import type { EvidenceRecord, StoredCall } from "../ledger/ledger";

export interface Board {
  source: "turso" | "demo";
  calls: StoredCall[];
  grades: StoredGrade[];
  evidenceById: Map<string, EvidenceRecord>;
}

interface SnapshotFile {
  calls: StoredCall[];
  evidence: EvidenceRecord[];
  grades?: StoredGrade[];
}

const snapshot = snapshotJson as unknown as SnapshotFile;

/**
 * Server-only. Turso credentials are read here and never sent to the browser.
 * With neither Turso variable set, or with DEMO_MODE=1, the committed snapshot is used.
 */
export const loadBoard = cache(async (): Promise<Board> => {
  if (useDemo(process.env)) return loadDemo();
  const url = process.env.TURSO_DATABASE_URL?.trim() ?? "";
  const token = process.env.TURSO_AUTH_TOKEN?.trim() ?? "";
  if (!url || !token) {
    throw new Error("Set both TURSO_DATABASE_URL and TURSO_AUTH_TOKEN, or neither to show the demo snapshot.");
  }
  const db = createClient({ url, authToken: token });
  try {
    return await loadTurso(db);
  } finally {
    db.close();
  }
});

function useDemo(env: NodeJS.ProcessEnv): boolean {
  const flag = env.DEMO_MODE?.trim().toLowerCase();
  if (flag === "1" || flag === "true") return true;
  const url = env.TURSO_DATABASE_URL?.trim();
  const token = env.TURSO_AUTH_TOKEN?.trim();
  return !url && !token;
}

function loadDemo(): Board {
  return {
    source: "demo",
    calls: [...snapshot.calls].sort((a, b) => (a.scannedAt < b.scannedAt ? 1 : -1)),
    grades: snapshot.grades ?? [],
    evidenceById: new Map(snapshot.evidence.map((row) => [row.id, row])),
  };
}

async function loadTurso(db: Client): Promise<Board> {
  const callsResult = await db.execute(
    `SELECT id, scanned_at, network, pool_address, base_token_address, base_token_symbol, pool_name,
            verdict, score, reasons_json, price_usd, reserve_in_usd, fdv_usd, volume_h24_usd,
            evidence_ids_json, grade_due_1h, grade_due_6h, grade_due_24h, memo_text, memo_source, verification_json
     FROM calls ORDER BY scanned_at DESC`,
  );
  const calls = callsResult.rows.map(rowToCall);
  await db.execute(`CREATE TABLE IF NOT EXISTS grades (
    call_id TEXT NOT NULL,
    horizon TEXT NOT NULL,
    graded_at TEXT NOT NULL,
    price_usd TEXT,
    reserve_in_usd TEXT,
    pct_change_price REAL,
    pct_change_liquidity REAL,
    outcome TEXT NOT NULL,
    evidence_id TEXT,
    PRIMARY KEY (call_id, horizon)
  )`);
  const gradesResult = await db.execute(
    `SELECT call_id, horizon, graded_at, price_usd, reserve_in_usd, pct_change_price, pct_change_liquidity, outcome, evidence_id
     FROM grades ORDER BY graded_at DESC`,
  );
  const grades = gradesResult.rows.map(rowToGrade);
  const ids = [...new Set([...uniqueEvidenceIds(calls), ...grades.flatMap((grade) => (grade.evidenceId ? [grade.evidenceId] : []))])];
  const evidenceById = new Map<string, EvidenceRecord>();
  if (ids.length > 0) {
    const placeholders = ids.map(() => "?").join(", ");
    const evidenceResult = await db.execute({
      sql: `SELECT id, content_hash, endpoint, params_json, fetched_at, http_status, body_json
            FROM evidence WHERE id IN (${placeholders})`,
      args: ids,
    });
    for (const row of evidenceResult.rows) {
      const record = rowToEvidence(row);
      evidenceById.set(record.id, record);
    }
  }
  return { source: "turso", calls, grades, evidenceById };
}

function rowToGrade(row: Row): StoredGrade {
  return {
    callId: String(row.call_id),
    horizon: String(row.horizon),
    gradedAt: String(row.graded_at),
    priceUsd: row.price_usd == null ? null : String(row.price_usd),
    reserveInUsd: row.reserve_in_usd == null ? null : String(row.reserve_in_usd),
    pctChangePrice: row.pct_change_price == null ? null : Number(row.pct_change_price),
    pctChangeLiquidity: row.pct_change_liquidity == null ? null : Number(row.pct_change_liquidity),
    outcome: String(row.outcome),
    evidenceId: row.evidence_id == null ? null : String(row.evidence_id),
  };
}

function uniqueEvidenceIds(calls: StoredCall[]): string[] {
  const ids = new Set<string>();
  for (const call of calls) {
    try {
      const parsed = JSON.parse(call.evidenceIdsJson) as unknown;
      if (!Array.isArray(parsed)) continue;
      for (const id of parsed) {
        if (typeof id === "string") ids.add(id);
      }
    } catch {
      // One bad cell does not hide the rest of the feed.
    }
  }
  return [...ids];
}

function rowToCall(row: Row): StoredCall {
  return {
    id: String(row.id),
    scannedAt: String(row.scanned_at),
    network: String(row.network),
    poolAddress: String(row.pool_address),
    baseTokenAddress: String(row.base_token_address),
    baseTokenSymbol: row.base_token_symbol == null ? null : String(row.base_token_symbol),
    poolName: row.pool_name == null ? null : String(row.pool_name),
    verdict: String(row.verdict),
    score: Number(row.score),
    reasonsJson: String(row.reasons_json),
    priceUsd: row.price_usd == null ? null : String(row.price_usd),
    reserveInUsd: row.reserve_in_usd == null ? null : String(row.reserve_in_usd),
    fdvUsd: row.fdv_usd == null ? null : String(row.fdv_usd),
    volumeH24Usd: row.volume_h24_usd == null ? null : String(row.volume_h24_usd),
    evidenceIdsJson: String(row.evidence_ids_json),
    gradeDue1h: String(row.grade_due_1h),
    gradeDue6h: String(row.grade_due_6h),
    gradeDue24h: String(row.grade_due_24h),
    memoText: String(row.memo_text),
    memoSource: String(row.memo_source),
    verificationJson: String(row.verification_json),
  };
}

function rowToEvidence(row: Row): EvidenceRecord {
  return {
    id: String(row.id),
    contentHash: String(row.content_hash),
    endpoint: String(row.endpoint),
    params: JSON.parse(String(row.params_json)) as Record<string, string>,
    fetchedAt: String(row.fetched_at),
    httpStatus: Number(row.http_status),
    bodyJson: String(row.body_json),
  };
}
