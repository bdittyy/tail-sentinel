import Link from "next/link";

export default function NotFound() {
  return (
    <div>
      <h1 className="text-2xl font-semibold">That call is not in the ledger.</h1>
      <p className="mt-2 text-sm text-slate-400">It may be from another database, or the id is wrong.</p>
      <Link href="/" className="mt-4 inline-block text-sm text-emerald-200 underline">
        Back to the feed
      </Link>
    </div>
  );
}
