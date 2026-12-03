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
        className="btn btn-primary"
      >
        Receipts
      </button>
      {open ? (
        <div className="fixed inset-0 z-40 flex justify-end bg-ink/70" role="presentation" onClick={() => setOpen(false)}>
          <aside
            role="dialog"
            aria-label="Evidence receipts"
            className="flex h-full w-full max-w-xl flex-col border-l border-line bg-ink-2 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-cream">Receipts</p>
                <p className="text-xs text-muted">Every reason and verified claim, tied to the saved response.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-1 text-sm text-muted transition hover:bg-surface hover:text-cream">
                Close
              </button>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[13rem_1fr]">
              <ul className="max-h-48 overflow-auto border-b border-line sm:max-h-none sm:border-r sm:border-b-0">
                {receipts.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(item.id)}
                      className={`block w-full px-3 py-3 text-left text-xs transition duration-200 ${item.id === active?.id ? "bg-surface-2 text-cream" : "text-muted hover:bg-surface hover:text-cream"}`}
                    >
                      <span className="mb-1 block uppercase tracking-wide text-faint">{item.kind}</span>
                      <span className="line-clamp-3">{item.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {active ? (
                <div className="min-h-0 overflow-auto px-4 py-4 text-sm">
                  <p className="text-cream">{active.title}</p>
                  <dl className="mt-4 space-y-2 text-xs text-muted">
                    <div>
                      <dt className="text-faint">Endpoint</dt>
                      <dd className="font-mono break-all text-cream">{active.endpoint}</dd>
                    </div>
                    <div>
                      <dt className="text-faint">Fetched</dt>
                      <dd className="font-mono text-cream">{active.fetchedAt || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-faint">JSON path</dt>
                      <dd className="font-mono break-all text-cream">{active.jsonPath ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-faint">Observed value</dt>
                      <dd className="font-mono break-all text-honey">{active.observed ?? "—"}</dd>
                    </div>
                  </dl>
                  {active.snippet ? (
                    <pre className="mt-4 overflow-auto rounded-xl border border-line bg-ink p-3 font-mono text-[11px] leading-relaxed text-cream">
                      {active.snippet}
                    </pre>
                  ) : (
                    <p className="mt-4 text-xs text-faint">This line has no stored response.</p>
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
