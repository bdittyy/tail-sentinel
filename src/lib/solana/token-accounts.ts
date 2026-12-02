/**
 * Reads getTokenAccountsByOwner (jsonParsed) responses.
 * Zero balances are dropped. The same mint in Token and Token-2022 keeps the larger balance.
 * The list is capped so a later CoinGecko lookup stays inside the rate limit.
 */

export interface SplTokenBalance {
  mint: string;
  /** Display amount as the RPC sent it. */
  uiAmount: string;
  /** Numeric amount used only for ordering. */
  uiAmountNumber: number;
  decimals: number;
  amountRaw: string;
}

export function isSolanaAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

export function parseSplTokenAccounts(
  bodies: unknown[],
  cap = 15,
): { tokens: SplTokenBalance[]; totalNonZero: number } {
  const byMint = new Map<string, SplTokenBalance>();
  let sawList = false;

  for (const body of bodies) {
    if (!isObject(body)) continue;
    const result = isObject(body.result) ? body.result : null;
    const value = result && Array.isArray(result.value) ? result.value : null;
    if (!value) continue;
    sawList = true;
    for (const row of value) {
      const parsed = readAccount(row);
      if (!parsed) continue;
      const prev = byMint.get(parsed.mint);
      if (!prev || parsed.uiAmountNumber > prev.uiAmountNumber) byMint.set(parsed.mint, parsed);
    }
  }

  if (!sawList) {
    throw new Error("Solana RPC did not return a token account list.");
  }

  const all = [...byMint.values()].sort((a, b) => {
    if (b.uiAmountNumber !== a.uiAmountNumber) return b.uiAmountNumber - a.uiAmountNumber;
    return a.mint < b.mint ? -1 : 1;
  });
  const limit = Math.max(0, cap);
  return { tokens: all.slice(0, limit), totalNonZero: all.length };
}

function readAccount(row: unknown): SplTokenBalance | null {
  if (!isObject(row) || !isObject(row.account)) return null;
  const data = isObject(row.account.data) ? row.account.data : null;
  const parsed = data && isObject(data.parsed) ? data.parsed : null;
  const info = parsed && isObject(parsed.info) ? parsed.info : null;
  if (!info || typeof info.mint !== "string" || !isSolanaAddress(info.mint)) return null;
  const amount = readAmount(info.tokenAmount);
  if (!amount) return null;
  return {
    mint: info.mint,
    uiAmount: amount.text,
    uiAmountNumber: amount.ui,
    decimals: amount.decimals,
    amountRaw: amount.raw,
  };
}

function readAmount(tokenAmount: unknown): { ui: number; text: string; decimals: number; raw: string } | null {
  if (!isObject(tokenAmount)) return null;
  const decimalsValue = typeof tokenAmount.decimals === "number" ? tokenAmount.decimals : Number(tokenAmount.decimals ?? 0);
  const decimals = Number.isFinite(decimalsValue) ? decimalsValue : 0;
  const raw = typeof tokenAmount.amount === "string" ? tokenAmount.amount : "";
  let text: string | null = null;
  let ui: number | null = null;
  if (typeof tokenAmount.uiAmountString === "string" && tokenAmount.uiAmountString.length > 0) {
    text = tokenAmount.uiAmountString;
    ui = Number(tokenAmount.uiAmountString);
  } else if (typeof tokenAmount.uiAmount === "number" && Number.isFinite(tokenAmount.uiAmount)) {
    ui = tokenAmount.uiAmount;
    text = String(tokenAmount.uiAmount);
  }
  if (ui == null || !Number.isFinite(ui)) {
    if (!/^\d+$/.test(raw)) return null;
    ui = Number(raw) / 10 ** decimals;
    text = String(ui);
  }
  if (!Number.isFinite(ui) || ui <= 0 || text == null) return null;
  return { ui, text, decimals, raw };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
