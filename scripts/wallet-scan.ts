import { createCoinGeckoClient } from "../src/lib/coingecko/client.js";
import { readRuntimeConfig } from "../src/lib/config.js";
import { fetchJupiterPrices } from "../src/lib/jupiter/price.js";
import { loadDotEnv } from "../src/lib/env.js";
import { openLedger } from "../src/lib/ledger/ledger.js";
import { scanWallet } from "../src/lib/wallet/scan.js";

/**
 * One read-only wallet scan. Prints the public RPC and Jupiter results.
 * No signature. No transaction.
 */
async function main(): Promise<void> {
  loadDotEnv();
  const address = process.argv[2]?.trim();
  if (!address) {
    throw new Error("Usage: npm run wallet-scan -- <solana-address>");
  }
  const config = readRuntimeConfig();
  const client = createCoinGeckoClient({
    demoApiKey: config.demoApiKey,
    proApiKey: config.proApiKey,
    minIntervalMs: config.minIntervalMs,
    cacheTtlMs: 0,
    maxRetries: config.maxRetries,
  });
  const ledger = await openLedger({
    url: config.databaseUrl,
    authToken: config.databaseAuthToken,
  });
  try {
    const result = await scanWallet({
      address,
      rpcUrl: config.solanaRpcUrl,
      maxTokens: config.walletMaxTokens,
      network: config.solanaNetwork,
      ledger,
      client,
      jupiterUrl: config.jupiterPriceUrl,
      knownCalls: [],
    });
    console.log(`address: ${result.address}`);
    console.log(`tier: ${result.tier}`);
    console.log(`rpc: ${result.rpc}`);
    console.log(`non-zero token accounts: ${result.tokenCount}`);
    console.log(`left out: ${result.leftOut}`);
    console.log(result.coingeckoNote);
    console.log(result.jupiterNote);
    for (const token of result.tokens) {
      console.log(
        [
          token.mint,
          `balance=${token.uiAmount}`,
          `verdict=${token.verdict ?? "none"}`,
          `cg=${token.coingeckoPriceUsd ?? "none"}`,
          `jup=${token.jupiterPriceUsd ?? "none"}`,
          `div=${token.divergencePct == null ? "none" : token.divergencePct.toFixed(2)}`,
        ].join(" "),
      );
    }
    const control = await fetchJupiterPrices(["So11111111111111111111111111111111111111112"], {
      url: config.jupiterPriceUrl,
    });
    const sol = control.byMint.So11111111111111111111111111111111111111112;
    console.log(`jupiter control SOL: status=${control.status} usdPrice=${sol?.raw ?? "none"}`);
  } finally {
    ledger.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : "Wallet scan failed.";
  console.error(message);
  process.exitCode = 1;
});
