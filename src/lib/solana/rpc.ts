const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

/**
 * Read-only. getTokenAccountsByOwner for Token and Token-2022.
 * No signature, no transaction.
 */
export async function fetchTokenAccountLists(
  address: string,
  rpcUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown[]> {
  const bodies: unknown[] = [];
  let firstError: Error | null = null;
  for (const programId of [SPL_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    try {
      bodies.push(await rpcCall(address, programId, rpcUrl, fetchImpl));
    } catch (err) {
      const error = err instanceof Error ? err : new Error("Solana RPC request failed.");
      if (!firstError) firstError = error;
    }
  }
  if (bodies.length === 0) {
    throw firstError ?? new Error("Solana RPC request failed.");
  }
  return bodies;
}

async function rpcCall(address: string, programId: string, rpcUrl: string, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getTokenAccountsByOwner",
      params: [address, { programId }, { encoding: "jsonParsed" }],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Solana RPC returned HTTP ${response.status}.`);
  }
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("Solana RPC returned a body that is not JSON.");
  }
}
