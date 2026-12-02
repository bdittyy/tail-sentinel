"use client";

import { useState } from "react";
import type { Receipt } from "../lib/dashboard/present";

export function ReceiptsDrawer({ receipts }: { receipts: Receipt[] }) {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState(receipts[0]?.id ?? "");
  const active = receipts.find((item) => item.id === activeId) ?? receipts[0];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-200"
      >
        Receipts
      </button>
      {open ? (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" role="presentation" onClick={() => setOpen(false)}>
          <aside
            role="dialog"
            aria-label="Evidence receipts"
            className="flex h-full w-full max-w-xl flex-col border-l border-white/10 bg-[#0c141c] shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div>
                <p className="text-sm font-semibold">Receipts</p>
                <p className="text-xs text-slate-400">Every reason and verified claim, tied to the saved response.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-md px-2 py-1 text-sm text-slate-300 hover:bg-white/10">
                Close
              </button>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[13rem_1fr]">
              <ul className="max-h-48 overflow-auto border-b border-white/10 sm:max-h-none sm:border-r sm:border-b-0">
                {receipts.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(item.id)}
                      className={`block w-full px-3 py-3 text-left text-xs ${item.id === active?.id ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5"}`}
                    >
                      <span className="mb-1 block uppercase tracking-wide text-slate-500">{item.kind}</span>
                      <span className="line-clamp-3">{item.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {active ? (
                <div className="min-h-0 overflow-auto px-4 py-4 text-sm">
                  <p className="text-slate-200">{active.title}</p>
                  <dl className="mt-4 space-y-2 text-xs text-slate-400">
                    <div>
                      <dt className="text-slate-500">Endpoint</dt>
                      <dd className="font-mono break-all text-slate-200">{active.endpoint}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Fetched</dt>
                      <dd className="font-mono text-slate-200">{active.fetchedAt || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">JSON path</dt>
                      <dd className="font-mono break-all text-slate-200">{active.jsonPath ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Observed value</dt>
                      <dd className="font-mono break-all text-emerald-200">{active.observed ?? "—"}</dd>
                    </div>
                  </dl>
                  {active.snippet ? (
                    <pre className="mt-4 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                      {active.snippet}
                    </pre>
                  ) : (
                    <p className="mt-4 text-xs text-slate-500">This line has no stored response.</p>
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
