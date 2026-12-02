"use client";

import dynamic from "next/dynamic";

export const WalletPanelLoader = dynamic(() => import("./wallet-panel").then((mod) => mod.WalletPanel), {
  ssr: false,
  loading: () => <p className="text-sm text-slate-400">Loading the wallet form.</p>,
});
