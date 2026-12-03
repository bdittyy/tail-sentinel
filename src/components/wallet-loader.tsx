"use client";

import dynamic from "next/dynamic";

export const WalletPanelLoader = dynamic(() => import("./wallet-panel").then((mod) => mod.WalletPanel), {
  ssr: false,
  loading: () => (
    <div className="panel px-4 py-6" aria-live="polite" aria-busy="true">
      <div className="h-11 animate-pulse rounded-xl bg-surface-2" />
      <p className="mt-3 text-sm text-faint">Loading the wallet form.</p>
    </div>
  ),
});
