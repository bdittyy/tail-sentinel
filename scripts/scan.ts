import { ledgerPersistenceLabel, readConfig } from "../src/lib/config.js";
import { createCoinGeckoClient } from "../src/lib/coingecko/client.js";
import { loadDotEnv } from "../src/lib/env.js";
import { openLedger } from "../src/lib/ledger/ledger.js";
import { formatSummary, runScan } from "../src/lib/scan/run-scan.js";

/**
 * One scan cycle. Safe to run with no secrets: that uses the public keyless
 * CoinGecko API and a local SQLite file.
 */
async function main(): Promise<void> {
  loadDotEnv();
  const config = readConfig();
  const client = createCoinGeckoClient({
    demoApiKey: config.demoApiKey,
    proApiKey: config.proApiKey,
    minIntervalMs: config.minIntervalMs,
    cacheTtlMs: config.cacheTtlMs,
    maxRetries: config.maxRetries,
  });
  console.error(`Tail Sentinel scan starting (tier: ${client.tier})`);

  const ledger = await openLedger({
    url: config.databaseUrl,
    authToken: config.databaseAuthToken,
  });

  try {
    const summary = await runScan({
      client,
      ledger,
      network: config.solanaNetwork,
      maxCandidates: config.maxCandidates,
      ledgerPersistence: ledgerPersistenceLabel(config.databaseUrl),
    });
    console.log(formatSummary(summary));
  } finally {
    ledger.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exitCode = 1;
});
