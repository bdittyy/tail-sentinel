import {
  CoinGeckoRequestError,
  isPlanGateError,
  type CoinGeckoClient,
  type QueryParams,
} from "../coingecko/client";
import { tokenInfoPath, tokenPoolsPath } from "../coingecko/paths";
import { fetchJupiterPrices, JUPITER_LEDGER_ENDPOINT, type JupiterMintPrice } from "../jupiter/price";
import { divergencePercent, priceDivergenceReason } from "../jupiter/divergence";
import type { EvidenceLedger } from "../ledger/ledger";
import { assessCandidate, decideVerdict, scoreFromReasons } from "../scan/risk";
import { fetchTokenAccountLists } from "../solana/rpc";
import { isSolanaAddress, parseSplTokenAccounts } from "../solana/token-accounts";
import type { WalletScanResult, WalletTokenRow } from "./types";

const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";

const KEYLESS_NOTE =
  "No Demo or Analyst key is set. CoinGecko returns 401 for token info and top pools without a key, so those calls were not sent. Balances are from the Solana RPC. Jupiter prices are filled in when Jupiter has the mint. No verdict was invented.";

const GRADED_NOTE =
  "Token info and top pools were requested from CoinGecko and stored in the evidence ledger. Verdicts use the same rules as a new-pool call. A verdict is not a claim that the token is safe.";

export interface ScanWalletInput {
  address: string;
  rpcUrl: string;
  maxTokens: number;
  network: string;
  ledger: EvidenceLedger;
  client: CoinGeckoClient;
  knownCalls: { id: string; baseTokenAddress: string; scannedAt: string }[];
  fetchImpl?: typeof fetch;
  jupiterUrl?: string;
}

export async function scanWallet(input: ScanWalletInput): Promise<WalletScanResult> {
  const address = input.address.trim();
  if (!isSolanaAddress(address)) {
    throw new Error("That is not a Solana address.");
  }

  const bodies = await fetchTokenAccountLists(address, input.rpcUrl, input.fetchImpl);
  const parsed = parseSplTokenAccounts(bodies, input.maxTokens);
  const callByMint = newestCallByMint(input.knownCalls);

  let jupiterByMint: Record<string, JupiterMintPrice | null> = {};
  let jupiterEvidenceId: string | null = null;
  let jupiterNote = "Jupiter did not answer. Balances are still shown.";
  try {
    const quote = await fetchJupiterPrices(
      parsed.tokens.map((token) => token.mint),
      { url: input.jupiterUrl, fetchImpl: input.fetchImpl },
    );
    const saved = await input.ledger.record({
      endpoint: JUPITER_LEDGER_ENDPOINT,
      params: { ids: parsed.tokens.map((token) => token.mint).join(",") },
      fetchedAt: quote.fetchedAt,
      httpStatus: quote.status,
      bodyJson: quote.rawText,
    });
    jupiterEvidenceId = saved.record.id;
    jupiterByMint = quote.byMint;
    const priced = Object.values(quote.byMint).filter((row) => row != null).length;
    jupiterNote =
      quote.status === 200
        ? `Jupiter Price API v3 priced ${priced} of ${parsed.tokens.length} mints. A mint Jupiter does not list is left blank. Evidence ${saved.record.id}.`
        : `Jupiter returned HTTP ${quote.status}. No Jupiter price is shown. The response is in the evidence ledger.`;
    if (quote.status === 200 && priced === 0 && parsed.totalNonZero > parsed.tokens.length) {
      jupiterNote += " The largest balances in this wallet had no Jupiter price.";
    }
  } catch {
    jupiterNote = "Jupiter did not answer. Balances are still shown. No price was invented.";
  }

  const rows: WalletTokenRow[] = [];
  let coingeckoNote = input.client.capabilities.tokenInfo ? GRADED_NOTE : KEYLESS_NOTE;
  let planBlocked = false;

  for (const token of parsed.tokens) {
    const jupiter = jupiterByMint[token.mint] ?? null;
    const base: WalletTokenRow = {
      mint: token.mint,
      uiAmount: token.uiAmount,
      decimals: token.decimals,
      verdict: null,
      score: null,
      reasons: [],
      callId: callByMint.get(token.mint) ?? null,
      coingeckoPriceUsd: null,
      jupiterPriceUsd: jupiter?.raw ?? null,
      divergencePct: null,
      divergenceFlag: false,
      note: null,
    };

    if (!input.client.capabilities.tokenInfo || planBlocked) {
      rows.push(base);
      continue;
    }

    const info = await fetchLogged(input.client, input.ledger, tokenInfoPath(input.network, token.mint));
    if (info.planGate) {
      planBlocked = true;
      coingeckoNote =
        "CoinGecko refused token info for this key. Later tokens were not requested. No verdict was invented for the tokens that were not looked up.";
      base.note = "CoinGecko refused token info for this tier.";
      rows.push(base);
      continue;
    }
    const pools = await fetchLogged(input.client, input.ledger, tokenPoolsPath(input.network, token.mint), {
      include: "base_token,quote_token,dex",
      page: 1,
    });
    if (pools.planGate) {
      planBlocked = true;
      coingeckoNote =
        "CoinGecko refused top pools for this key. Later tokens were not requested. No verdict was invented for the tokens that were not looked up.";
      base.note = "CoinGecko refused the top-pool list for this tier.";
      rows.push(base);
      continue;
    }
    if (!pools.ok || !pools.body || !pools.evidenceId) {
      base.note = `CoinGecko top pools failed (${pools.status ?? "no response"}). No verdict.`;
      rows.push(base);
      continue;
    }

    try {
      const assessment = assessCandidate({
        nowMs: Date.now(),
        poolIndex: 0,
        pool: { id: pools.evidenceId, body: pools.body },
        tokenInfo: info.ok && info.body && info.evidenceId ? { id: info.evidenceId, body: info.body } : null,
        topHolders: null,
        trades: null,
        ohlcv: null,
        extraEvidenceIds: info.evidenceId ? [info.evidenceId] : [],
      });
      const cg = assessment.snapshot.priceUsd != null ? Number(assessment.snapshot.priceUsd) : null;
      if (jupiter && cg != null && jupiterEvidenceId) {
        const reason = priceDivergenceReason({
          coingeckoUsd: cg,
          jupiterUsd: jupiter.usd,
          evidenceId: jupiterEvidenceId,
          jsonPath: `${token.mint}.usdPrice`,
          observed: jupiter.raw,
        });
        if (reason) {
          assessment.reasons.push(reason);
          assessment.verdict = decideVerdict(assessment.reasons);
          assessment.score = scoreFromReasons(assessment.reasons);
        }
      }
      const pct = jupiter && cg != null ? divergencePercent(cg, jupiter.usd) : null;
      base.verdict = assessment.verdict;
      base.score = assessment.score;
      base.reasons = assessment.reasons.map((item) => ({
        level: item.level,
        message: item.message,
        observed: item.observed,
      }));
      base.coingeckoPriceUsd = assessment.snapshot.priceUsd;
      base.divergencePct = pct;
      base.divergenceFlag = pct != null && Math.abs(pct) > 5;
      if (!info.ok) base.note = "Token info was missing, so mint and freeze authority stayed unverifiable.";
    } catch {
      base.note = "CoinGecko returned a pool list this scan could not read. No verdict.";
    }
    rows.push(base);
  }

  if (parsed.tokens.length === 0) {
    coingeckoNote = `${coingeckoNote} This address has no non-zero SPL token balance in the RPC response.`;
  }

  return {
    address,
    tier: input.client.tier,
    rpc: rpcLabel(input.rpcUrl),
    tokenCount: parsed.totalNonZero,
    leftOut: Math.max(0, parsed.totalNonZero - parsed.tokens.length),
    coingeckoNote,
    jupiterNote,
    tokens: rows,
  };
}

function newestCallByMint(calls: ScanWalletInput["knownCalls"]): Map<string, string> {
  const sorted = [...calls].sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));
  const byMint = new Map<string, string>();
  for (const call of sorted) {
    if (!byMint.has(call.baseTokenAddress)) byMint.set(call.baseTokenAddress, call.id);
  }
  return byMint;
}

function rpcLabel(url: string): string {
  if (url === DEFAULT_RPC) return url;
  try {
    return `custom endpoint (${new URL(url).host})`;
  } catch {
    return "custom endpoint";
  }
}

interface Logged {
  ok: boolean;
  status: number | null;
  evidenceId: string | null;
  body: unknown;
  planGate: boolean;
}

async function fetchLogged(
  client: CoinGeckoClient,
  ledger: EvidenceLedger,
  endpoint: string,
  params?: QueryParams,
): Promise<Logged> {
  try {
    const result = await client.get(endpoint, params);
    const saved = await ledger.record({
      endpoint: result.endpoint,
      params: result.params,
      fetchedAt: result.fetchedAt,
      httpStatus: result.status,
      bodyJson: result.rawText,
    });
    return { ok: true, status: result.status, evidenceId: saved.record.id, body: result.body, planGate: false };
  } catch (err) {
    if (!(err instanceof CoinGeckoRequestError)) throw err;
    let evidenceId: string | null = null;
    if (err.bodyText) {
      const saved = await ledger.record({
        endpoint: err.endpoint,
        params: err.params,
        fetchedAt: err.fetchedAt,
        httpStatus: err.status,
        bodyJson: err.bodyText,
      });
      evidenceId = saved.record.id;
    }
    return { ok: false, status: err.status, evidenceId, body: null, planGate: isPlanGateError(err) };
  }
}
