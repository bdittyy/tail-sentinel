import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { createClient, type Client } from "@libsql/client";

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

export interface EvidenceLedger {
  record(input: EvidenceInput): Promise<EvidenceWrite>;
  getById(id: string): Promise<EvidenceRecord | null>;
  count(): Promise<number>;
  close(): void;
}

export interface OpenLedgerOptions {
  url: string;
  authToken?: string;
}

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

async function readById(db: Client, id: string): Promise<EvidenceRecord | null> {
  const result = await db.execute({
    sql: `SELECT id, content_hash, endpoint, params_json, fetched_at, http_status, body_json
          FROM evidence WHERE id = ?`,
    args: [id],
  });
  const row = result.rows[0];
  if (!row) return null;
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
