"use client";

import { useMemo, useState } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import Link from "next/link";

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
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 font-mono text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-300/40"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-emerald-400/15 px-4 py-2 text-sm font-semibold text-emerald-100 ring-1 ring-emerald-300/30 disabled:opacity-50"
        >
          {busy ? "Scanning" : "Scan address"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void connectPhantom()}
          className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-slate-100 disabled:opacity-50"
        >
          Connect Phantom
        </button>
      </form>
      <p className="mt-2 text-xs text-slate-500">Phantom is used only for its public key. Connecting does not approve a transaction.</p>
      {error ? <p className="mt-3 text-sm text-rose-200">{error}</p> : null}
      {result ? <WalletResult result={result} /> : null}
    </div>
  );
}

function WalletResult({ result }: { result: WalletScanResult }) {
  return (
    <div className="mt-6">
      <p className="text-sm text-slate-300">{result.coingeckoNote}</p>
      <p className="mt-2 text-sm text-slate-400">{result.jupiterNote}</p>
      <p className="mt-2 font-mono text-xs text-slate-500">
        {result.tokenCount} non-zero SPL {result.tokenCount === 1 ? "balance" : "balances"}
        {result.leftOut > 0 ? ` · ${result.leftOut} left out of this scan` : ""} · tier {result.tier} · {result.rpc}
      </p>
      {result.tokens.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">No SPL token balance to show.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {result.tokens.map((token) => (
            <li key={token.mint} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex flex-wrap items-center gap-2">
                {token.verdict ? <VerdictBadge verdict={token.verdict} /> : <span className="text-xs text-slate-400">Not graded</span>}
                {token.score != null ? <span className="text-xs text-slate-400">Score {token.score}</span> : null}
                {token.divergenceFlag ? <span className="text-xs text-amber-100">Prices diverge</span> : null}
              </div>
              <p className="mt-2 font-mono text-xs text-slate-300 break-all">{token.mint}</p>
              <p className="mt-1 text-sm text-slate-200">
                Balance {token.uiAmount} · {token.decimals} decimals
              </p>
              <p className="mt-1 text-sm text-slate-400">
                CoinGecko {token.coingeckoPriceUsd ? formatUsd(token.coingeckoPriceUsd) : "—"} · Jupiter{" "}
                {token.jupiterPriceUsd ? formatUsd(token.jupiterPriceUsd) : "—"} · divergence {formatDivergence(token.divergencePct)}
              </p>
              {token.note ? <p className="mt-2 text-sm text-slate-400">{token.note}</p> : null}
              {token.reasons.length > 0 ? (
                <ul className="mt-2 space-y-1 text-sm text-slate-300">
                  {token.reasons.slice(0, 4).map((reason, index) => (
                    <li key={`${reason.message}-${index}`}>{reason.message}</li>
                  ))}
                </ul>
              ) : null}
              {token.callId ? (
                <p className="mt-2 text-sm">
                  <Link className="text-emerald-200 underline-offset-2 hover:underline" href={`/call/${token.callId}`}>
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
