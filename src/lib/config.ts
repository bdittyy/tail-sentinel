/**
 * Server-only configuration.
 *
 * This file reads API keys from the environment. Do not import it from
 * browser code or a Next.js Client Component. When the dashboard is added,
 * put `import "server-only"` at the top of this file.
 *
 * The CoinGecko client itself never reads process.env. Callers pass the
 * key in, which keeps the key out of any module a browser bundle might import
 * by accident as long as this file stays on the server.
 */

export interface AppConfig {
  /** Set only when COINGECKO_DEMO_API_KEY is non-blank. */
  demoApiKey?: string;
  /** Set only when COINGECKO_PRO_API_KEY is non-blank. Wins over the demo key. */
  proApiKey?: string;
  /** Undefined means "use the tier default" inside the client. */
  minIntervalMs?: number;
  cacheTtlMs: number;
  maxRetries: number;
  maxCandidates: number;
  solanaNetwork: string;
  databaseUrl: string;
  databaseAuthToken?: string;
  /** Set only when GEMINI_API_KEY is non-blank. Server-side only. */
  geminiApiKey?: string;
  geminiModel: string;
  /** Public Solana JSON-RPC. Default is the public mainnet endpoint. */
  solanaRpcUrl: string;
  /** How many SPL tokens a wallet scan looks up. Default 15. */
  walletMaxTokens: number;
  /** Jupiter Price API v3. Default is the public lite host. */
  jupiterPriceUrl: string;
}

const LOCAL_DATABASE_URL = "file:data/ledger.db";

const DEFAULT_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
const DEFAULT_JUPITER_PRICE_URL = "https://lite-api.jup.ag/price/v3";

/**
 * Settings for the website and local commands.
 * Does not apply the CI ledger check. The scanner uses `readConfig`, which does.
 */
export function readRuntimeConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const databaseUrl = blankToUndefined(env.TURSO_DATABASE_URL) ?? LOCAL_DATABASE_URL;
  const databaseAuthToken = blankToUndefined(env.TURSO_AUTH_TOKEN);

  if (isRemoteDatabase(databaseUrl) && !databaseAuthToken) {
    throw new Error(
      "TURSO_AUTH_TOKEN is required when TURSO_DATABASE_URL is a remote database (libsql:// or https://).",
    );
  }

  const network = blankToUndefined(env.SOLANA_NETWORK) ?? "solana";
  if (!/^[a-z0-9_-]+$/.test(network)) {
    throw new Error("SOLANA_NETWORK must be a CoinGecko network id such as solana.");
  }

  const geminiModel = blankToUndefined(env.GEMINI_MODEL) ?? "gemini-3.5-flash-lite";
  if (!/^[A-Za-z0-9._-]+$/.test(geminiModel)) {
    throw new Error("GEMINI_MODEL must be a model id such as gemini-3.5-flash-lite.");
  }

  return {
    demoApiKey: blankToUndefined(env.COINGECKO_DEMO_API_KEY),
    proApiKey: blankToUndefined(env.COINGECKO_PRO_API_KEY),
    minIntervalMs: readOptionalInt(env, "COINGECKO_MIN_INTERVAL_MS", 0, 120_000),
    cacheTtlMs: readOptionalInt(env, "COINGECKO_CACHE_TTL_MS", 0, 86_400_000) ?? 0,
    maxRetries: readOptionalInt(env, "COINGECKO_MAX_RETRIES", 0, 8) ?? 4,
    maxCandidates: readOptionalInt(env, "SCAN_MAX_CANDIDATES", 1, 20) ?? 5,
    solanaNetwork: network,
    databaseUrl,
    databaseAuthToken,
    geminiApiKey: blankToUndefined(env.GEMINI_API_KEY),
    geminiModel,
    solanaRpcUrl: readHttpsUrl(env, "SOLANA_RPC_URL", DEFAULT_SOLANA_RPC_URL),
    walletMaxTokens: readOptionalInt(env, "WALLET_MAX_TOKENS", 1, 50) ?? 15,
    jupiterPriceUrl: readHttpsUrl(env, "JUPITER_PRICE_URL", DEFAULT_JUPITER_PRICE_URL),
  };
}

export function readConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  assertCiLedger(env);
  return readRuntimeConfig(env);
}

export function isRemoteDatabase(url: string): boolean {
  return /^(libsql|https|http|wss|ws):\/\//.test(url);
}

/**
 * One-line startup label. Does not include the database URL or token.
 * CI never reaches the local-file label: a missing Turso setting throws first.
 */
export function ledgerPersistenceLabel(url: string): string {
  return isRemoteDatabase(url) ? "ledger: turso" : "ledger: local file";
}

/**
 * GitHub Actions sets CI and GITHUB_ACTIONS. A scan there must not fall back
 * to a file on the runner, because that file is deleted when the job ends.
 */
export function assertCiLedger(env: Record<string, string | undefined>): void {
  if (!isCi(env)) return;
  const missing = ["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN"].filter((name) => !blankToUndefined(env[name]));
  if (missing.length === 0) return;
  const names = missing.join(" and ");
  const verb = missing.length === 1 ? "is" : "are";
  throw new Error(
    `Refusing to scan in CI because ${names} ${verb} not set. GitHub Actions deletes a local ledger file when the job ends, so the scan would exit green and keep nothing. Add the missing secret under Settings → Secrets and variables → Actions.`,
  );
}

function isCi(env: Record<string, string | undefined>): boolean {
  return Boolean(blankToUndefined(env.CI) || blankToUndefined(env.GITHUB_ACTIONS));
}

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readHttpsUrl(env: Record<string, string | undefined>, name: string, fallback: string): string {
  const raw = blankToUndefined(env[name]) ?? fallback;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${name} must be an https URL.`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${name} must be an https URL.`);
  }
  return raw;
}

function readOptionalInt(
  env: Record<string, string | undefined>,
  name: string,
  min: number,
  max: number,
): number | undefined {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return undefined;
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new Error(`${name} must be a whole number.`);
  }
  const value = Number(raw.trim());
  if (value < min || value > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return value;
}
