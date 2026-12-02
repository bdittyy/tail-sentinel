import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { createClient, type Client, type Row } from "@libsql/client";

/**
 * Evidence ledger.
 *
 * Every CoinGecko response is stored as its own row: endpoint, query params,
 * timestamp, HTTP status, the raw JSON, a sha256 of that JSON, and a stable
 * id derived from those fields. The same inputs always produce the same id,
 * so writing a row twice does not duplicate it.
 *
 * Local file URLs (file:...) work with no account. A Turso URL
 * (libsql://... or https://...) uses TURSO_AUTH_TOKEN.
 */

export interface EvidenceInput {
  endpoint: string;
  params: Record<string, string>;
  fetchedAt: string;
  httpStatus: number;
  /** Exact response text. Do not re-serialize parsed JSON. */
  bodyJson: string;
}

export interface EvidenceRecord {
  id: string;
  contentHash: string;
  endpoint: string;
  params: Record<string, string>;
  fetchedAt: string;
  httpStatus: number;
  bodyJson: string;
}

export interface EvidenceWrite {
  record: EvidenceRecord;
  /** False when this exact response was already stored. */
  inserted: boolean;
}

/**
 * One graded pool. The snapshot is what a later 1h / 6h / 24h check will compare.
 * `verdict` is only Watch, Caution, or Avoid. The memo is already verification-filtered.
 */
export interface StoredCall {
  id: string;
  scannedAt: string;
  network: string;
  poolAddress: string;
  baseTokenAddress: string;
  baseTokenSymbol: string | null;
  poolName: string | null;
  verdict: string;
  score: number;
  reasonsJson: string;
  priceUsd: string | null;
  reserveInUsd: string | null;
  fdvUsd: string | null;
  volumeH24Usd: string | null;
  evidenceIdsJson: string;
  gradeDue1h: string;
  gradeDue6h: string;
  gradeDue24h: string;
  memoText: string;
  memoSource: string;
  verificationJson: string;
}

export interface EvidenceLedger {
  record(input: EvidenceInput): Promise<EvidenceWrite>;
  getById(id: string): Promise<EvidenceRecord | null>;
  count(): Promise<number>;
  saveCall(input: StoredCall): Promise<{ inserted: boolean }>;
  getCall(id: string): Promise<StoredCall | null>;
  countCalls(): Promise<number>;
  listCallsAt(scannedAt: string): Promise<StoredCall[]>;
  /** Newest evidence row for this endpoint and query, or null. */
  latestEvidence(endpoint: string, params: Record<string, string>): Promise<EvidenceRecord | null>;
  close(): void;
}

export interface OpenLedgerOptions {
  url: string;
  authToken?: string;
}

const CALL_SELECT = `SELECT id, scanned_at, network, pool_address, base_token_address, base_token_symbol, pool_name,
  verdict, score, reasons_json, price_usd, reserve_in_usd, fdv_usd, volume_h24_usd,
  evidence_ids_json, grade_due_1h, grade_due_6h, grade_due_24h, memo_text, memo_source, verification_json
  FROM calls`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  params_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  http_status INTEGER NOT NULL,
  body_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_fetched_at ON evidence (fetched_at);
CREATE INDEX IF NOT EXISTS idx_evidence_content_hash ON evidence (content_hash);
CREATE INDEX IF NOT EXISTS idx_evidence_endpoint ON evidence (endpoint);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  scanned_at TEXT NOT NULL,
  network TEXT NOT NULL,
  pool_address TEXT NOT NULL,
  base_token_address TEXT NOT NULL,
  base_token_symbol TEXT,
  pool_name TEXT,
  verdict TEXT NOT NULL,
  score INTEGER NOT NULL,
  reasons_json TEXT NOT NULL,
  price_usd TEXT,
  reserve_in_usd TEXT,
  fdv_usd TEXT,
  volume_h24_usd TEXT,
  evidence_ids_json TEXT NOT NULL,
  grade_due_1h TEXT NOT NULL,
  grade_due_6h TEXT NOT NULL,
  grade_due_24h TEXT NOT NULL,
  memo_text TEXT NOT NULL,
  memo_source TEXT NOT NULL,
  verification_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calls_scanned_at ON calls (scanned_at);
CREATE INDEX IF NOT EXISTS idx_calls_grade_due_1h ON calls (grade_due_1h);
CREATE TABLE IF NOT EXISTS grades (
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
);
CREATE INDEX IF NOT EXISTS idx_grades_graded_at ON grades (graded_at);
`;

export async function openLedger(options: OpenLedgerOptions): Promise<EvidenceLedger> {
  ensureParentDirectory(options.url);
  const authToken = options.authToken?.trim();
  const db = createClient({
    url: options.url,
    authToken: authToken ? authToken : undefined,
  });
  await db.executeMultiple(SCHEMA);

  let closed = false;
  return {
    async record(input) {
      const paramsJson = canonicalParamsJson(input.params);
      const contentHash = sha256(input.bodyJson);
      const id = evidenceId({
        endpoint: input.endpoint,
        paramsJson,
        fetchedAt: input.fetchedAt,
        httpStatus: input.httpStatus,
        bodyJson: input.bodyJson,
      });
      const result = await db.execute({
        sql: `INSERT OR IGNORE INTO evidence
              (id, content_hash, endpoint, params_json, fetched_at, http_status, body_json)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [id, contentHash, input.endpoint, paramsJson, input.fetchedAt, input.httpStatus, input.bodyJson],
      });
      const stored = await readById(db, id);
      if (!stored) {
        throw new Error("The evidence row was written but could not be read back.");
      }
      return { record: stored, inserted: Number(result.rowsAffected) > 0 };
    },
    getById(id) {
      return readById(db, id);
    },
    async count() {
      const result = await db.execute("SELECT COUNT(*) AS n FROM evidence");
      return Number(result.rows[0]?.n ?? 0);
    },
    async saveCall(input) {
      const result = await db.execute({
        sql: `INSERT OR IGNORE INTO calls (
          id, scanned_at, network, pool_address, base_token_address, base_token_symbol, pool_name,
          verdict, score, reasons_json, price_usd, reserve_in_usd, fdv_usd, volume_h24_usd,
          evidence_ids_json, grade_due_1h, grade_due_6h, grade_due_24h, memo_text, memo_source, verification_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          input.id,
          input.scannedAt,
          input.network,
          input.poolAddress,
          input.baseTokenAddress,
          input.baseTokenSymbol,
          input.poolName,
          input.verdict,
          input.score,
          input.reasonsJson,
          input.priceUsd,
          input.reserveInUsd,
          input.fdvUsd,
          input.volumeH24Usd,
          input.evidenceIdsJson,
          input.gradeDue1h,
          input.gradeDue6h,
          input.gradeDue24h,
          input.memoText,
          input.memoSource,
          input.verificationJson,
        ],
      });
      return { inserted: Number(result.rowsAffected) > 0 };
    },
    getCall(id) {
      return readCall(db, id);
    },
    async countCalls() {
      const result = await db.execute("SELECT COUNT(*) AS n FROM calls");
      return Number(result.rows[0]?.n ?? 0);
    },
    async listCallsAt(scannedAt) {
      const result = await db.execute({
        sql: `${CALL_SELECT} WHERE scanned_at = ? ORDER BY pool_address`,
        args: [scannedAt],
      });
      return result.rows.map(rowToCall);
    },
    async latestEvidence(endpoint, params) {
      const result = await db.execute({
        sql: `SELECT id, content_hash, endpoint, params_json, fetched_at, http_status, body_json
              FROM evidence WHERE endpoint = ? AND params_json = ?
              ORDER BY fetched_at DESC LIMIT 1`,
        args: [endpoint, canonicalParamsJson(params)],
      });
      const row = result.rows[0];
      if (!row) return null;
      return evidenceFromRow(row);
    },
    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}

export function canonicalParamsJson(params: Record<string, string>): string {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(params).sort()) sorted[key] = params[key];
  return JSON.stringify(sorted);
}

export function evidenceId(parts: {
  endpoint: string;
  paramsJson: string;
  fetchedAt: string;
  httpStatus: number;
  bodyJson: string;
}): string {
  return sha256(
    [parts.endpoint, parts.paramsJson, parts.fetchedAt, String(parts.httpStatus), parts.bodyJson].join("\n"),
  );
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function rowToCall(row: Row): StoredCall {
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

async function readCall(db: Client, id: string): Promise<StoredCall | null> {
  const result = await db.execute({
    sql: `${CALL_SELECT} WHERE id = ?`,
    args: [id],
  });
  const row = result.rows[0];
  return row ? rowToCall(row) : null;
}

async function readById(db: Client, id: string): Promise<EvidenceRecord | null> {
  const result = await db.execute({
    sql: `SELECT id, content_hash, endpoint, params_json, fetched_at, http_status, body_json
          FROM evidence WHERE id = ?`,
    args: [id],
  });
  const row = result.rows[0];
  return row ? evidenceFromRow(row) : null;
}

function evidenceFromRow(row: Row): EvidenceRecord {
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

function ensureParentDirectory(url: string): void {
  if (!url.startsWith("file:")) return;
  let path = url.slice("file:".length);
  if (path.startsWith("//")) {
    path = path.replace(/^\/\/[^/]*/, "");
  }
  const dir = dirname(path);
  if (!dir || dir === ".") return;
  mkdirSync(dir, { recursive: true });
}
