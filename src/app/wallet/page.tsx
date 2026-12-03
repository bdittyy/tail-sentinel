import { Attribution } from "../../components/chrome";
import { WalletPanelLoader } from "../../components/wallet-loader";

export default function WalletPage() {
  return (
    <article className="max-w-5xl">
      <h1 className="text-3xl font-semibold tracking-tight text-cream sm:text-4xl">Wallet scan</h1>
      <p className="mt-3 max-w-3xl leading-relaxed text-cream">
        Read-only. Paste a Solana address, or connect Phantom so Tail Sentinel can read the public key. This page never asks for a signature and never sends a transaction.
      </p>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
        Balances come from a public Solana RPC. With a Demo or Analyst key, each token is looked up on CoinGecko and run through the same Watch, Caution, and Avoid rules. Without a key, those lookups are skipped and no verdict is invented. At most 15 tokens are checked, largest balance first.
      </p>
      <div className="mt-6">
        <WalletPanelLoader />
      </div>
      <div className="mt-8">
        <Attribution />
      </div>
    </article>
  );
}
