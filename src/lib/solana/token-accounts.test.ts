import { describe, expect, it } from "vitest";

import { isSolanaAddress, parseSplTokenAccounts } from "./token-accounts";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const DUST = "So11111111111111111111111111111111111111112";

function account(mint: string, ui: string, amount: string, decimals = 6) {
  return {
    account: {
      data: {
        parsed: {
          info: {
            mint,
            tokenAmount: { amount, decimals, uiAmount: Number(ui), uiAmountString: ui },
          },
        },
      },
    },
  };
}

function rpc(accounts: unknown[]) {
  return { jsonrpc: "2.0", id: 1, result: { value: accounts } };
}

describe("SPL token account parsing", () => {
  it("drops zero balances, keeps the larger duplicate mint, and caps the list", () => {
    const spl = rpc([
      account(USDC, "2.5", "2500000"),
      account(BONK, "0", "0", 5),
      account(DUST, "10", "10000000000", 9),
      account("not-a-mint", "5", "5", 0),
    ]);
    const token2022 = rpc([account(USDC, "1", "1000000"), account(BONK, "1000", "100000000000", 5)]);
    const parsed = parseSplTokenAccounts([spl, token2022], 2);
    expect(parsed.totalNonZero).toBe(3);
    expect(parsed.tokens.map((token) => token.mint)).toEqual([BONK, DUST]);
    expect(parsed.tokens[0]?.uiAmount).toBe("1000");
    const usdc = parseSplTokenAccounts([spl, token2022], 15).tokens.find((token) => token.mint === USDC);
    expect(usdc?.uiAmount).toBe("2.5");
    expect(usdc?.decimals).toBe(6);
  });

  it("rejects a response that is not a token account list and accepts an empty wallet", () => {
    expect(() => parseSplTokenAccounts([{ error: { message: "bad" } }], 15)).toThrow(/token account list/);
    const empty = parseSplTokenAccounts([rpc([])], 15);
    expect(empty.tokens).toEqual([]);
    expect(empty.totalNonZero).toBe(0);
  });

  it("checks Solana address shape", () => {
    expect(isSolanaAddress(USDC)).toBe(true);
    expect(isSolanaAddress("  ")).toBe(false);
    expect(isSolanaAddress("0OIl-not-base58")).toBe(false);
    expect(isSolanaAddress("short")).toBe(false);
  });
});
