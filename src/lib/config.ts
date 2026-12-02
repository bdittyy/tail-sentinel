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
}

const LOCAL_DATABASE_URL = "file:data/ledger.db";

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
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

  const geminiModel = blankToUndefined(env.GEMINI_MODEL) ?? "gemini-2.5-flash";
  if (!/^[A-Za-z0-9._-]+$/.test(geminiModel)) {
    throw new Error("GEMINI_MODEL must be a model id such as gemini-2.5-flash.");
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
  };
}

export function isRemoteDatabase(url: string): boolean {
  return /^(libsql|https|http|wss|ws):\/\//.test(url);
}

/**
 * Text for the scan summary. Does not include the database URL or token.
 */
export function ledgerPersistenceLabel(url: string): string {
  if (isRemoteDatabase(url)) {
    return "turso (rows persist between runs, including GitHub Actions)";
  }
  return "local file data/ledger.db (kept on this machine; GitHub Actions discards it unless TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are set)";
}

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readOptionalInt(
  env: NodeJS.ProcessEnv,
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
