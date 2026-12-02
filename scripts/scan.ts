import { ledgerPersistenceLabel, readConfig } from "../src/lib/config.js";
import { fetchJupiterPrices } from "../src/lib/jupiter/price.js";
import { createCoinGeckoClient } from "../src/lib/coingecko/client.js";
import { GeminiConfigError, writeGeminiMemo } from "../src/lib/gemini/narrator.js";
import { loadDotEnv } from "../src/lib/env.js";
import { openLedger } from "../src/lib/ledger/ledger.js";
import type { NarratorInput } from "../src/lib/scan/memo.js";
import { formatSummary, runScan } from "../src/lib/scan/run-scan.js";
import type { MemoDraft } from "../src/lib/scan/verify.js";
import { formatCallPush } from "../src/lib/telegram/format.js";
import { sendTelegramMessage } from "../src/lib/telegram/send.js";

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
  console.error(ledgerPersistenceLabel(config.databaseUrl));
  const memoNote = config.geminiApiKey
    ? "Gemini is enabled. A failed request falls back to the rule template. Dropped sentences are left out of the memo."
    : "GEMINI_API_KEY is not set, so memos use the rule template.";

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
      memoNote,
      writeMemo: config.geminiApiKey ? (input) => writeOrTemplate(config.geminiApiKey as string, config.geminiModel, input) : undefined,
      jupiter: (mint) => fetchJupiterPrices([mint], { url: config.jupiterPriceUrl }),
    });
    console.log(formatSummary(summary));
    await pushNewCalls(ledger, summary.scannedAt);
  } finally {
    ledger.close();
  }
}

async function writeOrTemplate(apiKey: string, model: string, input: NarratorInput): Promise<MemoDraft> {
  try {
    return await writeGeminiMemo({ apiKey, model, input });
  } catch (err) {
    const message = (err instanceof Error ? err.message : "Gemini request failed").split(apiKey).join("[redacted]");
    if (err instanceof GeminiConfigError) {
      console.error(message);
      throw err;
    }
    console.error(`Gemini memo failed, using the template. ${message}`);
    throw err;
  }
}

async function pushNewCalls(ledger: Awaited<ReturnType<typeof openLedger>>, scannedAt: string): Promise<void> {
  const channel = process.env.TELEGRAM_CHANNEL_ID?.trim();
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!channel || !token) return;
  const calls = await ledger.listCallsAt(scannedAt);
  for (const call of calls) {
    try {
      await sendTelegramMessage(token, channel, formatCallPush(call));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Telegram push failed";
      console.error(message.split(token).join("[redacted]"));
    }
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exitCode = 1;
});
