import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { canonicalParamsJson, evidenceId, openLedger, sha256, type EvidenceLedger } from "./ledger.js";

const opened: Array<{ ledger: EvidenceLedger; dir: string }> = [];

afterEach(async () => {
  for (const item of opened.splice(0)) {
    item.ledger.close();
    await rm(item.dir, { recursive: true, force: true });
  }
});

async function tempLedger(): Promise<EvidenceLedger> {
  const dir = await mkdtemp(join(tmpdir(), "tail-sentinel-ledger-"));
  const ledger = await openLedger({ url: `file:${join(dir, "ledger.db")}` });
  opened.push({ ledger, dir });
  return ledger;
}

const body = JSON.stringify({ data: [{ id: "solana_pool", attributes: { reserve_in_usd: "10" } }] });

describe("evidence ledger", () => {
  it("stores the raw JSON and reads it back by a stable id", async () => {
    const ledger = await tempLedger();
    const saved = await ledger.record({
      endpoint: "/onchain/networks/solana/new_pools",
      params: { page: "1", include: "base_token,quote_token,dex" },
      fetchedAt: "2026-12-02T20:00:00.000Z",
      httpStatus: 200,
      bodyJson: body,
    });

    expect(saved.inserted).toBe(true);
    expect(saved.record.contentHash).toBe(sha256(body));
    expect(saved.record.id).toBe(
      evidenceId({
        endpoint: "/onchain/networks/solana/new_pools",
        paramsJson: canonicalParamsJson({ include: "base_token,quote_token,dex", page: "1" }),
        fetchedAt: "2026-12-02T20:00:00.000Z",
        httpStatus: 200,
        bodyJson: body,
      }),
    );

    const loaded = await ledger.getById(saved.record.id);
    expect(loaded?.bodyJson).toBe(body);
    expect(loaded?.endpoint).toBe("/onchain/networks/solana/new_pools");
    expect(loaded?.httpStatus).toBe(200);
    expect(loaded?.fetchedAt).toBe("2026-12-02T20:00:00.000Z");
    expect(loaded?.params).toEqual({ include: "base_token,quote_token,dex", page: "1" });
    expect(await ledger.count()).toBe(1);
    expect(await ledger.getById("missing")).toBeNull();
  });

  it("keeps a second fetch of the same body when the timestamp differs, and ignores an exact duplicate", async () => {
    const ledger = await tempLedger();
    const first = await ledger.record({
      endpoint: "/onchain/networks/solana/new_pools",
      params: { page: "1" },
      fetchedAt: "2026-12-02T20:00:00.000Z",
      httpStatus: 200,
      bodyJson: body,
    });
    const second = await ledger.record({
      endpoint: "/onchain/networks/solana/new_pools",
      params: { page: "1" },
      fetchedAt: "2026-12-02T20:15:00.000Z",
      httpStatus: 200,
      bodyJson: body,
    });
    const duplicate = await ledger.record({
      endpoint: "/onchain/networks/solana/new_pools",
      params: { page: "1" },
      fetchedAt: "2026-12-02T20:00:00.000Z",
      httpStatus: 200,
      bodyJson: body,
    });

    expect(first.record.id).not.toBe(second.record.id);
    expect(first.record.contentHash).toBe(second.record.contentHash);
    expect(duplicate.inserted).toBe(false);
    expect(duplicate.record.id).toBe(first.record.id);
    expect(await ledger.count()).toBe(2);
  });

  it("stores quotes and odd parameter values without changing the body", async () => {
    const ledger = await tempLedger();
    const oddBody = '{"note":"quote \\" and semicolon; drop table evidence"}';
    const saved = await ledger.record({
      endpoint: "/onchain/networks/solana/tokens/abc/info",
      params: { q: `a'b"c` },
      fetchedAt: "2026-12-02T20:00:00.000Z",
      httpStatus: 401,
      bodyJson: oddBody,
    });
    const loaded = await ledger.getById(saved.record.id);
    expect(loaded?.bodyJson).toBe(oddBody);
    expect(loaded?.params.q).toBe(`a'b"c`);
    expect(loaded?.httpStatus).toBe(401);
  });
});
