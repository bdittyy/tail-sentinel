/** Path builders. The client adds the host and /api/v3. */

export function newPoolsPath(network: string): string {
  return `/onchain/networks/${encodeURIComponent(network)}/new_pools`;
}

export function tokenInfoPath(network: string, tokenAddress: string): string {
  return `/onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(tokenAddress)}/info`;
}

export function topHoldersPath(network: string, tokenAddress: string): string {
  return `/onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(tokenAddress)}/top_holders`;
}

export const MEGAFILTER_PATH = "/onchain/pools/megafilter";

/**
 * Analyst filter for recently created Solana pools with some liquidity
 * and volume. Empty results fall back to the unfiltered new-pools list.
 * `no_honeypot` is not supported on Solana, so it is not requested.
 */
export function megafilterParams(network: string): Record<string, string | number> {
  return {
    networks: network,
    sort: "pool_created_at_desc",
    pool_created_hour_max: 6,
    reserve_in_usd_min: 5000,
    h24_volume_usd_min: 10000,
    include: "base_token,quote_token,dex",
  };
}
