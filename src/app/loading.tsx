export default function Loading() {
  return (
    <div className="space-y-4" aria-live="polite" aria-busy="true">
      <div className="h-9 w-52 animate-pulse rounded-lg bg-surface-2" />
      <div className="h-4 w-72 max-w-full animate-pulse rounded bg-surface" />
      <div className="panel h-36 animate-pulse" />
      <div className="panel h-36 animate-pulse" />
      <p className="text-sm text-faint">Loading the ledger.</p>
    </div>
  );
}
