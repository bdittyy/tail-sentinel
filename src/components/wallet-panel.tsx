"use client";

import { useMemo, useState } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import Link from "next/link";

import { roundLongDecimal, scoreClass } from "../lib/dashboard/display";
import { formatUsd } from "../lib/dashboard/format";
import { formatDivergence } from "../lib/jupiter/divergence";
import type { WalletScanResult } from "../lib/wallet/types";
import { VerdictBadge } from "./chrome";

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";

export function WalletPanel() {
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={PUBLIC_RPC}>
      <WalletProvider wallets={wallets} autoConnect={false}>
        <WalletForm />
      </WalletProvider>
    </ConnectionProvider>
  );
}

function WalletForm() {
  const { wallets } = useWallet();
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WalletScanResult | null>(null);

  async function scan(nextAddress: string) {
    const trimmed = nextAddress.trim();
    setAddress(trimmed);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/wallet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: trimmed }),
      });
      const body = (await response.json()) as WalletScanResult & { error?: string };
      if (!response.ok) {
        setResult(null);
        setError(body.error ?? "Wallet scan failed.");
        return;
      }
      setResult(body);
    } catch {
      setResult(null);
      setError("Wallet scan failed.");
    } finally {
      setBusy(false);
    }
  }

  async function connectPhantom() {
    const phantom = wallets.find((wallet) => wallet.adapter.name === "Phantom");
    if (!phantom) {
      setError("Phantom is not available in this browser. Paste an address instead.");
      return;
    }
    try {
      await phantom.adapter.connect();
      const key = phantom.adapter.publicKey?.toBase58();
      if (!key) {
        setError("Phantom connected without a public key. Paste an address instead.");
        return;
      }
      await scan(key);
    } catch {
      setError("Phantom was not connected. Paste an address instead. No signature was requested.");
    }
  }

  return (
    <div>
      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void scan(address);
        }}
      >
        <label className="sr-only" htmlFor="wallet-address">
          Solana address
        </label>
        <input
          id="wallet-address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="Solana address"
          spellCheck={false}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-sm text-cream outline-none transition placeholder:text-faint focus:border-honey/60"
        />
        <button
          type="submit"
          disabled={busy}
          className="btn btn-primary"
        >
          {busy ? "Scanning" : "Scan address"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void connectPhantom()}
          className="btn btn-secondary"
        >
          Connect Phantom
        </button>
      </form>
      <p className="mt-2 text-xs text-faint">Phantom is used only for its public key. Connecting does not approve a transaction.</p>
      {error ? <p className="mt-3 text-sm text-avoid">{error}</p> : null}
      {result ? <WalletResult result={result} /> : null}
    </div>
  );
}

function showAmount(raw: string): string {
  return /\.\d{2,}$/.test(raw) ? roundLongDecimal(raw) : raw;
}

function WalletResult({ result }: { result: WalletScanResult }) {
  return (
    <div className="mt-6">
      <p className="text-sm leading-relaxed text-cream">{result.coingeckoNote}</p>
      <p className="mt-2 text-sm leading-relaxed text-muted">{result.jupiterNote}</p>
      <p className="mt-2 font-mono text-xs text-faint">
        {result.tokenCount} non-zero SPL {result.tokenCount === 1 ? "balance" : "balances"}
        {result.leftOut > 0 ? ` · ${result.leftOut} left out of this scan` : ""} · tier {result.tier} · {result.rpc}
      </p>
      {result.tokens.length === 0 ? (
        <p className="panel mt-4 px-4 py-6 text-sm text-muted">No SPL token balance to show.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {result.tokens.map((token) => (
            <li key={token.mint} className="panel p-4">
              <div className="flex flex-wrap items-center gap-2">
                {token.verdict ? <VerdictBadge verdict={token.verdict} /> : <span className="text-xs text-muted">Not graded</span>}
                {token.score != null ? <span className={`metric text-xs ${scoreClass(token.score)}`}>Score {token.score}</span> : null}
                {token.divergenceFlag ? <span className="text-xs text-honey">Prices diverge</span> : null}
              </div>
              <p className="mt-2 break-all font-mono text-xs text-muted">{token.mint}</p>
              <p className="mt-1 text-sm text-body">
                Balance <span className="metric" title={token.uiAmount}>{showAmount(token.uiAmount)}</span> ·{" "}
                <span className="metric">{token.decimals}</span> decimals
              </p>
              <p className="mt-1 text-sm text-body">
                CoinGecko <span className="metric">{token.coingeckoPriceUsd ? formatUsd(token.coingeckoPriceUsd) : "—"}</span> · Jupiter{" "}
                <span className="metric">{token.jupiterPriceUsd ? formatUsd(token.jupiterPriceUsd) : "—"}</span> · divergence{" "}
                <span className="metric">{formatDivergence(token.divergencePct)}</span>
              </p>
              {token.note ? <p className="mt-2 text-sm text-muted">{token.note}</p> : null}
              {token.reasons.length > 0 ? (
                <ul className="mt-2 space-y-1 text-sm text-cream">
                  {token.reasons.slice(0, 4).map((reason, index) => (
                    <li key={`${reason.message}-${index}`}>{reason.message}</li>
                  ))}
                </ul>
              ) : null}
              {token.callId ? (
                <p className="mt-2 text-sm">
                  <Link className="text-honey underline decoration-honey/40 underline-offset-4 transition hover:text-cream" href={`/call/${token.callId}`}>
                    Existing Tail Sentinel call
                  </Link>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
