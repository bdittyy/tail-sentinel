/**
 * Writes the committed demo snapshot from the live Turso ledger.
 * Only real calls and the evidence rows they reference are included.
 *
 *   TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... npm run export-snapshot
 *   npm run export-snapshot -- 25
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createClient, type Row } from "@libsql/client";
import type { EvidenceRecord, StoredCall } from "../src/lib/ledger/ledger.js";
import { secretNamesInSnapshot, selectCallsForSnapshot } from "../src/lib/dashboard/snapshot.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const destination = join(root, "src/lib/fixtures/demo-snapshot.json");

const SECRET_NAMES = [
  "TURSO_DATABASE_URL",
  "TURSO_AUTH_TOKEN",
  "COINGECKO_PRO_API_KEY",
  "COINGECKO_DEMO_API_KEY",
  "GEMINI_API_KEY",
] as const;

async function main(): Promise<void> {
  const url = process.env.TURSO_DATABASE_URL?.trim() ?? "";
  const token = process.env.TURSO_AUTH_TOKEN?.trim() ?? "";
  if (!url || !token) {
    throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are both required to export the snapshot.");
  }
  const limit = readLimit(process.argv[2] ?? process.env.SNAPSHOT_LIMIT);
  const db = createClient({ url, authToken: token });
  try {
    const result = await db.execute(
      `SELECT id, scanned_at, network, pool_address, base_token_address, base_token_symbol, pool_name,
              verdict, score, reasons_json, price_usd, reserve_in_usd, fdv_usd, volume_h24_usd,
              evidence_ids_json, grade_due_1h, grade_due_6h, grade_due_24h, memo_text, memo_source, verification_json
       FROM calls ORDER BY scanned_at DESC`,
    );
    const calls = result.rows.map(rowToCall);
    const picked = selectCallsForSnapshot(calls, limit);
    const ids = uniqueEvidenceIds(picked);
    const evidence: EvidenceRecord[] = [];
    if (ids.length > 0) {
      const placeholders = ids.map(() => "?").join(", ");
      const evidenceResult = await db.execute({
        sql: `SELECT id, content_hash, endpoint, params_json, fetched_at, http_status, body_json
              FROM evidence WHERE id IN (${placeholders})`,
        args: ids,
      });
      evidence.push(...evidenceResult.rows.map(rowToEvidence));
    }
    const snapshot = {
      exported_at: new Date().toISOString(),
      source:
        "Exported from the live Turso ledger by scripts/export-snapshot.ts. Only real calls and the evidence rows they reference.",
      calls: picked,
      evidence,
    };
    const json = `${JSON.stringify(snapshot, null, 2)}\n`;
    const leaked = secretNamesInSnapshot(
      json,
      SECRET_NAMES.map((name) => ({ name, value: process.env[name] })),
    );
    if (leaked.length > 0) {
      throw new Error(`Refusing to write the snapshot because it contains secret value(s): ${leaked.join(", ")}.`);
    }
    writeFileSync(destination, json);
    const verdicts = [...new Set(picked.map((call) => call.verdict))].sort();
    console.log(
      `Wrote ${picked.length} calls and ${evidence.length} evidence rows (${verdicts.join(", ") || "no verdicts"}) to src/lib/fixtures/demo-snapshot.json`,
    );
  } finally {
    db.close();
  }
}

function readLimit(raw: string | undefined): number {
  if (!raw || raw.trim() === "") return 25;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 200) {
    throw new Error("The snapshot limit must be a whole number from 1 to 200.");
  }
  return value;
}

function uniqueEvidenceIds(calls: StoredCall[]): string[] {
  const ids = new Set<string>();
  for (const call of calls) {
    const parsed = JSON.parse(call.evidenceIdsJson) as unknown;
    if (!Array.isArray(parsed)) continue;
    for (const id of parsed) {
      if (typeof id === "string") ids.add(id);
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

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exitCode = 1;
});
