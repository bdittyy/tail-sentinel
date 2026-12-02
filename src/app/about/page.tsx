import { Attribution } from "../../components/chrome";

export default function AboutPage() {
  return (
    <article className="max-w-3xl">
      <h1 className="text-3xl font-semibold tracking-tight">How Tail Sentinel works</h1>
      <p className="mt-3 text-slate-300">
        An always-on scout for brand-new Solana pools. It does not trade, and a verdict is not a claim that a token is safe.
      </p>

      <ol className="mt-8 space-y-4">
        <Step n="1" title="Scan">
          GitHub Actions runs the scanner every 15 minutes. It asks CoinGecko for new Solana pools, and, when an Analyst key is set, for megafilter, token info, top holders, trades, and candles.
        </Step>
        <Step n="2" title="Evidence ledger">
          Every response is stored in Turso: the endpoint, the query, the time, and the raw JSON. The dashboard reads that database on the server. The keys never reach the browser.
        </Step>
        <Step n="3" title="Risk rules">
          Plain code looks for mint or freeze authority, thin liquidity, a very new pool, concentrated holders, elevated developer holding, one-sided trades, and a candle window that falls by half. Honeypot status on Solana and holder data are labeled unverifiable. The only verdicts are Watch, Caution, and Avoid.
        </Step>
        <Step n="4" title="Memo">
          Gemini writes a short memo from those facts. If the key is missing or the request fails, a template fills the same sentences from the rules.
        </Step>
        <Step n="5" title="Verifier">
          Each number in the memo has to match the saved response, including a value rounded to the decimals in the sentence. Anything else is dropped. The Grounded badge is that count.
        </Step>
        <Step n="6" title="Grading">
          After each scan, the grader checks calls whose 1 hour, 6 hours, or 24 hours have passed. It stores the new CoinGecko pool response and marks the call correct or incorrect from those numbers. The track record page shows the hit rate. If nothing is due yet, that page says so.
        </Step>
        <Step n="7" title="Wallet and Jupiter">
          The wallet page reads a Solana address or a Phantom public key. It does not ask for a signature or send a transaction. Jupiter Price API v3 is compared with the CoinGecko price. A gap wider than 5% is a Caution reason on a new scan.
        </Step>
      </ol>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">How CoinGecko API is used</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          CoinGecko onchain data is the product. The scanner calls the REST API for Solana new pools, and with a key for token info, pool trades, pool OHLCV, megafilter, and top holders. A Demo or Analyst key is sent only as a header from the scanner and from this server. The feed, the memo, and the receipts are those responses. Nothing on the page is a number the ledger cannot show.
        </p>
        <p className="mt-3">
          <Attribution />
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">How Solana is used</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          Solana is the chain being scanned. CoinGecko’s network id is solana. Each call is a Solana pool address and a base-token mint. The wallet page asks a public RPC for SPL token balances. Phantom, when it is used, only supplies the public key. The app does not send a transaction or ask for a signature.
        </p>
      </section>
    </article>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: string }) {
  return (
    <li className="flex gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-sm font-semibold text-emerald-200">{n}</span>
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-300">{children}</p>
      </div>
    </li>
  );
}
