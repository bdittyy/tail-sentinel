import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ledgerPersistenceLabel, readConfig } from "./config.js";
import { loadDotEnv } from "./env.js";

describe("readConfig", () => {
  it("uses keyless defaults when nothing is set", () => {
    const config = readConfig({});
    expect(config.demoApiKey).toBeUndefined();
    expect(config.proApiKey).toBeUndefined();
    expect(config.maxCandidates).toBe(5);
    expect(config.cacheTtlMs).toBe(0);
    expect(config.maxRetries).toBe(4);
    expect(config.solanaNetwork).toBe("solana");
    expect(config.geminiApiKey).toBeUndefined();
    expect(config.geminiModel).toBe("gemini-3.5-flash-lite");
    expect(config.databaseUrl).toBe("file:data/ledger.db");
    expect(config.databaseAuthToken).toBeUndefined();
    expect(config.minIntervalMs).toBeUndefined();
    expect(config.solanaRpcUrl).toBe("https://api.mainnet-beta.solana.com");
    expect(config.walletMaxTokens).toBe(15);
    expect(config.jupiterPriceUrl).toBe("https://lite-api.jup.ag/price/v3");
  });

  it("treats blank keys as unset and keeps a pro key when both are present", () => {
    const config = readConfig({
      COINGECKO_DEMO_API_KEY: "  ",
      COINGECKO_PRO_API_KEY: " analyst-key ",
      SCAN_MAX_CANDIDATES: "3",
    });
    expect(config.demoApiKey).toBeUndefined();
    expect(config.proApiKey).toBe("analyst-key");
    expect(config.maxCandidates).toBe(3);
  });

  it("requires a Turso token for a remote database and does not echo the URL in the label", () => {
    expect(() => readConfig({ TURSO_DATABASE_URL: "libsql://sentinel.turso.io" })).toThrow(/TURSO_AUTH_TOKEN/);
    const config = readConfig({
      TURSO_DATABASE_URL: "libsql://sentinel.turso.io",
      TURSO_AUTH_TOKEN: "secret-token",
    });
    expect(config.databaseUrl).toBe("libsql://sentinel.turso.io");
    expect(config.databaseAuthToken).toBe("secret-token");
    const label = ledgerPersistenceLabel(config.databaseUrl);
    expect(label).toBe("ledger: turso");
    expect(label).not.toContain("sentinel.turso.io");
    expect(label).not.toContain("secret-token");
    expect(ledgerPersistenceLabel("file:data/ledger.db")).toBe("ledger: local file");
  });

  it("refuses a CI scan when a Turso setting is missing and still allows a local file outside CI", () => {
    expect(() => readConfig({ CI: "true" })).toThrow(/TURSO_DATABASE_URL and TURSO_AUTH_TOKEN/);
    expect(() => readConfig({ GITHUB_ACTIONS: "true", TURSO_AUTH_TOKEN: "token" })).toThrow(/TURSO_DATABASE_URL/);
    expect(() => readConfig({ CI: "true", TURSO_DATABASE_URL: "libsql://sentinel.turso.io" })).toThrow(/TURSO_AUTH_TOKEN/);
    const local = readConfig({});
    expect(local.databaseUrl).toBe("file:data/ledger.db");
    const ci = readConfig({
      CI: "true",
      GITHUB_ACTIONS: "true",
      TURSO_DATABASE_URL: "libsql://sentinel.turso.io",
      TURSO_AUTH_TOKEN: "token",
    });
    expect(ci.databaseUrl).toBe("libsql://sentinel.turso.io");
  });

  it("rejects a candidate cap outside 1-20", () => {
    expect(() => readConfig({ SCAN_MAX_CANDIDATES: "50" })).toThrow(/SCAN_MAX_CANDIDATES/);
  });
});

describe("loadDotEnv", () => {
  it("fills blanks and does not override variables already set", () => {
    const dir = mkdtempSync(join(tmpdir(), "dotenv-"));
    const path = join(dir, ".env");
    writeFileSync(path, '# comment\nCOINGECKO_DEMO_API_KEY="demo-key"\nSCAN_MAX_CANDIDATES=2\nALREADY=from-file\n');
    const env: Record<string, string | undefined> = { ALREADY: "from-shell" };
    loadDotEnv(path, env);
    expect(env.COINGECKO_DEMO_API_KEY).toBe("demo-key");
    expect(env.SCAN_MAX_CANDIDATES).toBe("2");
    expect(env.ALREADY).toBe("from-shell");
  });
});
