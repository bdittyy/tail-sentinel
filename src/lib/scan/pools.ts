/**
 * Reads a CoinGecko onchain pool list (new pools or megafilter).
 * Both endpoints use the same JSON:API shape: data[] pools plus included tokens.
 */

export interface PoolCandidate {
  poolAddress: string;
  poolName: string | null;
  baseTokenAddress: string;
  baseTokenSymbol: string | null;
  quoteTokenAddress: string | null;
  reserveInUsd: string | null;
  poolCreatedAt: string | null;
  dexId: string | null;
  /** Index of this pool in the response `data` array. Citation paths use it. */
  sourceIndex: number;
}

interface JsonObject {
  [key: string]: unknown;
}

export function parsePoolList(body: unknown): PoolCandidate[] {
  if (!isObject(body) || !Array.isArray(body.data)) {
    throw new Error("CoinGecko pool response is missing data[].");
  }

  const tokens = new Map<string, JsonObject>();
  if (Array.isArray(body.included)) {
    for (const item of body.included) {
      if (!isObject(item) || item.type !== "token" || typeof item.id !== "string") continue;
      tokens.set(item.id, isObject(item.attributes) ? item.attributes : {});
    }
  }

  const pools: PoolCandidate[] = [];
  for (let index = 0; index < body.data.length; index++) {
    const item = body.data[index];
    if (!isObject(item) || item.type !== "pool") continue;
    const attributes = isObject(item.attributes) ? item.attributes : {};
    const relationships = isObject(item.relationships) ? item.relationships : {};
    const baseRel = relationshipId(relationships.base_token);
    const baseToken = baseRel ? tokens.get(baseRel) : undefined;
    const baseTokenAddress = asString(baseToken?.address) ?? addressFromId(baseRel);
    const poolAddress = asString(attributes.address) ?? addressFromId(typeof item.id === "string" ? item.id : null);
    if (!baseTokenAddress || !poolAddress) continue;

    const quoteRel = relationshipId(relationships.quote_token);
    const quoteToken = quoteRel ? tokens.get(quoteRel) : undefined;

    pools.push({
      poolAddress,
      poolName: asString(attributes.name),
      baseTokenAddress,
      baseTokenSymbol: asString(baseToken?.symbol),
      quoteTokenAddress: asString(quoteToken?.address) ?? addressFromId(quoteRel),
      reserveInUsd: asString(attributes.reserve_in_usd),
      poolCreatedAt: asString(attributes.pool_created_at),
      dexId: relationshipId(relationships.dex),
      sourceIndex: index,
    });
  }
  return pools;
}

/** First pool wins for each base mint. Stops at `max`. */
export function selectCandidates(pools: PoolCandidate[], max: number): PoolCandidate[] {
  const seen = new Set<string>();
  const selected: PoolCandidate[] = [];
  for (const pool of pools) {
    if (seen.has(pool.baseTokenAddress)) continue;
    seen.add(pool.baseTokenAddress);
    selected.push(pool);
    if (selected.length >= max) break;
  }
  return selected;
}

function relationshipId(value: unknown): string | null {
  if (!isObject(value) || !isObject(value.data)) return null;
  return typeof value.data.id === "string" ? value.data.id : null;
}

/** CoinGecko ids look like `solana_<address>`. The address itself can contain nothing we need to split. */
function addressFromId(id: string | null): string | null {
  if (!id) return null;
  const splitAt = id.indexOf("_");
  if (splitAt <= 0 || splitAt === id.length - 1) return null;
  return id.slice(splitAt + 1);
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
