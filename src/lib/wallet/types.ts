export interface WalletReason {
  level: string;
  message: string;
  observed: string | null;
}

export interface WalletTokenRow {
  mint: string;
  uiAmount: string;
  decimals: number;
  verdict: "Watch" | "Caution" | "Avoid" | null;
  score: number | null;
  reasons: WalletReason[];
  callId: string | null;
  coingeckoPriceUsd: string | null;
  jupiterPriceUsd: string | null;
  divergencePct: number | null;
  divergenceFlag: boolean;
  note: string | null;
}

export interface WalletScanResult {
  address: string;
  tier: string;
  rpc: string;
  tokenCount: number;
  leftOut: number;
  coingeckoNote: string;
  jupiterNote: string;
  tokens: WalletTokenRow[];
}
