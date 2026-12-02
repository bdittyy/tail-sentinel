# Tail Sentinel

An always-on scout for brand-new Solana pools. It pulls onchain data from the CoinGecko API, saves every response in an evidence ledger, and writes a Watch, Caution, or Avoid call whose memo keeps only numbers that match a saved response. It will re-check those calls at 1 hour, 6 hours, and 24 hours once that grader exists. The price and liquidity from each call are already stored for that check.

It does not trade, and it does not tell you to buy or sell. A verdict is not a claim that a token is safe.

**Data by CoinGecko API**

Not financial advice.

Built from scratch for the CoinGecko Long Tail hackathon (December 2026). It is not a Builder Kit recipe.

## What works today

One command asks CoinGecko for the latest Solana pools and stores the raw response.

- No API key: the public keyless API is used. New pools work. Token info, trades, OHLCV, megafilter, and top holders are skipped. CoinGecko returns 401 for those without a key (token info, trades, OHLCV) or without an Analyst plan (megafilter and top holders). Each pool is still graded from the pool list. Missing security data is called unverifiable, and the verdict stays Caution rather than Watch.
- Demo key: token info, recent trades, and 5-minute OHLCV are fetched for each selected pool.
- Analyst / Pro key: megafilter chooses the candidates when it returns pools, and top holders are fetched too.
- Every response is a row in the ledger: endpoint, query, time, HTTP status, raw JSON, and a sha256. The same response is not stored twice.
- Each graded pool is a `calls` row: verdict, reasons, price, liquidity, volume, the evidence ids, and the times the call should be re-checked (1h, 6h, 24h). The memo is either Gemini or the rule template. Sentences whose numbers are not in the ledger are dropped.

The website, Telegram, and the outcome grader come later. Nothing here places an order.

## Setup

You need Node.js 20 or newer. Node.js 22 is what the scheduled job uses. Check:

```bash
node -v
```

If that fails, install Node from https://nodejs.org (the LTS download).

Then, in this folder:

```bash
npm install
cp .env.example .env
npm test
npm run scan
```

Leave `.env` as copied to run with no key. The scan prints a short summary. A good run says `pools found:` is more than 0, `calls written:` is at least 1, and `ledger rows written:` is at least 1. A keyless run cannot reach Watch, because mint and freeze authority were not checked. Very thin liquidity can still come back Avoid.

The ledger file is `data/ledger.db`. It stays on this computer. It is listed in `.gitignore`, so `git status` will not show it and it will not be committed.

Run the tests again any time with:

```bash
npm test
```

## Dashboard

The website is a Next.js app in this same repo. It reads the Turso ledger on the server. The browser never sees `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN`.

```bash
npm run dev
```

Open http://localhost:3000. With Turso blank, the pages use the committed demo snapshot and show a Demo data banner. Until someone runs the export, that snapshot is the one real BONO pool captured from CoinGecko on 2 Dec 2026, graded from that response only. It has no Watch or Avoid cards. Those filters say so instead of inventing a call. Set `DEMO_MODE=1` to force the snapshot even if Turso is filled in. With both Turso variables set, the feed is the live calls, newest first, and the page refreshes every 60 seconds.

To replace the snapshot with the live ledger, run **Actions → Refresh demo snapshot → Run workflow**, or locally:

```bash
npm run export-snapshot
```

That reads Turso, keeps the latest 25 calls, adds the newest call of any verdict those 25 missed, and writes only those calls and the evidence rows they cite. It refuses to write the file if a configured secret value appears in it.

Deploy the repo to Vercel Hobby. Add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` as server environment variables, not `NEXT_PUBLIC_` ones. Leave them empty on a preview if you want the demo snapshot.

Pages: `/` the feed, `/call/[id]` the memo, receipts, and grade checks, `/track-record` the hit rate, `/about` how the pipeline works.

`npm run grade` checks calls whose 1 hour, 6 hours, or 24 hours have passed and stores the new pool response. In GitHub Actions it runs after each scan. Missing Turso settings fail that job. `npm run telegram:set-webhook` points the bot at `https://<VERCEL_URL>/api/telegram`.

## Schedule

Two workflows are checked in:

- **Test** (`.github/workflows/test.yml`) runs on every push to `main` and on pull requests. It does not call CoinGecko. A push therefore does not run a scan, and the scan job is not listed on that push.
- **Scan** (`.github/workflows/scan.yml`) runs every 15 minutes, and when you start it by hand. GitHub only runs that timer from the default branch (`main`).

To run a scan before the next quarter-hour: open the repository on GitHub, choose **Actions**, choose **Scan**, then **Run workflow**. You can type a candidate cap or leave it blank. The job prints whether each secret is set or missing, without printing the secret, then runs `npm run scan`. With the Analyst key and the Turso secrets set, that run uses the full data path and keeps the rows.

The scan logs `ledger: turso` or `ledger: local file` before it calls CoinGecko. On your machine, a missing Turso URL uses `data/ledger.db`. In GitHub Actions (`CI` or `GITHUB_ACTIONS` is set), a missing `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` stops the job and names the missing one. The runner would otherwise delete that file at the end and the job would still look green. The scanner uses `@libsql/client`, so the same code talks to the local file or to Turso.

If GitHub emails you that Actions minutes are running low, open `.github/workflows/scan.yml` and change `*/15 * * * *` to `*/30 * * * *`.

## Environment variables

Copy `.env.example` to `.env` for scans on your machine. For the schedule, add secrets in GitHub: repository **Settings → Secrets and variables → Actions → New repository secret**. Names must match exactly. Variables that are not secret (the candidate cap, the network id) can be Actions **variables** instead of secrets.

Later, when the site is deployed, put the same names in the Vercel project under **Settings → Environment Variables**. Do not put them in a `NEXT_PUBLIC_` variable. The key must stay on the server.

| Variable | Needed now? | Where |
| --- | --- | --- |
| `COINGECKO_PRO_API_KEY` | No for a local keyless scan. Set on GitHub so the schedule can call token info, trades, OHLCV, megafilter, and top holders. This is the Analyst key from https://tally.so/r/4arjxO | `.env` on your machine, GitHub Actions secret, later Vercel |
| `COINGECKO_DEMO_API_KEY` | No. Used only when the Pro key is blank. Unlocks token info, trades, and OHLCV. | Same three places |
| `GEMINI_API_KEY` | No. When it is set, each call gets a Gemini memo (`gemini-3.5-flash-lite`). When it is blank, the rule template is used. The key stays on the server. | `.env`, GitHub Actions secret, later Vercel (not `NEXT_PUBLIC_`) |
| `GEMINI_MODEL` | No. Default `gemini-3.5-flash-lite`. | `.env` or the workflow, which already sets this |
| `TURSO_DATABASE_URL` | No for a local scan. Required if the scheduled job should keep history. Looks like `libsql://your-db-your-org.turso.io` | `.env`, GitHub Actions secret, later Vercel |
| `TURSO_AUTH_TOKEN` | Required together with the URL. Turso shows it when you create the database. | `.env`, GitHub Actions secret, later Vercel |
| `SCAN_MAX_CANDIDATES` | No. Default 5. Allowed range 1–20. | `.env` or a GitHub Actions variable |
| `COINGECKO_MIN_INTERVAL_MS` | No. Default 8000 (keyless), 2100 (demo), 150 (pro). | `.env` or a GitHub Actions variable |
| `COINGECKO_CACHE_TTL_MS` | No. Default 0 (off). | `.env` or a GitHub Actions variable |
| `COINGECKO_MAX_RETRIES` | No. Default 4 extra tries after a 429 or a 5xx. | `.env` or a GitHub Actions variable |
| `SOLANA_NETWORK` | No. Default `solana`. | `.env` or a GitHub Actions variable |
| `SOLANA_RPC_URL` | No. Default `https://api.mainnet-beta.solana.com`. The wallet page uses it for `getTokenAccountsByOwner` only. | `.env`, optional GitHub Actions variable, optional Vercel variable |
| `WALLET_MAX_TOKENS` | No. Default 15. Range 1–50. Caps how many SPL tokens a wallet scan looks up. | `.env`, optional GitHub Actions variable, optional Vercel variable |
| `JUPITER_PRICE_URL` | No. Default `https://lite-api.jup.ag/price/v3`. No key. The scanner and the call page use it. | `.env`, optional GitHub Actions variable, optional Vercel variable |

No new secret is required. Jupiter and the public Solana RPC work with the defaults. A blank secret is the same as leaving it out: the scan still runs.

For wallet verdicts on the deployed site, set `COINGECKO_PRO_API_KEY` (or the Demo key) on Vercel as well as on GitHub. The site already needs `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to store those responses. Without a CoinGecko key the wallet page still loads, shows RPC balances and Jupiter prices, and says that token info was not requested.

## How the pieces fit

```
scripts/scan.ts          the command `npm run scan`
src/lib/coingecko/       HTTP client: keyless, Demo, or Pro, with retries and a rate gap
src/lib/ledger/          evidence rows and call rows in SQLite or Turso
src/lib/scan/            one cycle, the rules, the template memo, and the verifier
src/lib/jupiter/         Jupiter Price API v3 and the divergence check
src/lib/wallet/          read-only SPL balance scan
src/lib/gemini/          optional Gemini memo (server only)
src/lib/dashboard/       server-side reads for the website
src/app/                 Next.js pages
src/lib/config.ts        reads environment variables (server only)
```

A Next.js app can be added beside this without moving the scanner. Put pages in `app/` and import server code from `src/lib`. The path alias `@/*` already points at `src/*`. Do not import `src/lib/config.ts`, the CoinGecko client, or the Gemini narrator from a Client Component. That is the rule that keeps both keys off the website.

## How CoinGecko API is used

The scanner calls the CoinGecko onchain REST API. A key, when one is set, is sent only as a header (`x-cg-demo-api-key` on `api.coingecko.com`, or `x-cg-pro-api-key` on `pro-api.coingecko.com`). It is never put in the URL.

Calls this version knows how to make:

- `GET /onchain/networks/solana/new_pools` on every run. Works with no key. Pools created in the past 48 hours, 20 per page, with the base token, quote token, and DEX included.
- `GET /onchain/networks/solana/tokens/{mint}/info` for each selected base token when a Demo or Analyst key is set. This is the token security and holder metadata (GT score, mint and freeze authority, holder counts). The public API returns 401 for it with no key, and the scanner does not keep calling it after that.
- `GET /onchain/networks/solana/pools/{pool}/trades` when a key is set. Recent trades. The request does not send `per_page`, because that parameter is Analyst-only; the default response is the recent trade list.
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=5&limit=12&currency=usd&token=base` when a key is set. One hour of 5-minute candles.
- `GET /onchain/pools/megafilter` when `COINGECKO_PRO_API_KEY` is set. Filters to Solana pools created in the last 6 hours with at least $5,000 liquidity and $10,000 of 24 hour volume. If it returns nothing or the plan refuses it, the new-pools list is used instead. The megafilter response id is stored on the call as context.
- `GET /onchain/networks/solana/tokens/{mint}/top_holders?holders=max` when that same Pro key is set. Analyst plan and above. Holder data is in beta. A refusal skips the rest of the holder calls for that run.
- `GET /onchain/networks/solana/tokens/{mint}/pools` from the wallet page, when a Demo or Analyst key is set. The first pool in that list is passed through the same risk rules. The raw response is stored in the ledger.

Jupiter is separate from CoinGecko. Each new scan calls `GET https://lite-api.jup.ag/price/v3?ids={mint}` with no key, stores that JSON in the ledger, and compares `usdPrice` with the CoinGecko pool price. A gap wider than 5% adds a Caution reason. If Jupiter has no price for the mint, the call is still saved.

Failed requests (429 and 5xx) are retried with a pause. Other errors are stored when CoinGecko sent a body, then the scan moves on. One bad token does not cancel the run. A failure of the new-pools call does cancel it, because there is nothing to inspect.

## What a call means

Rules in `src/lib/scan/risk.ts` read only fields from those responses. Examples: mint or freeze authority still enabled, very thin liquidity, a pool created in the last 30 minutes, a sharp price change on a thin book, concentrated holder distribution, elevated developer holding, one-sided trades, a candle window that drops by half. Holder distribution includes pool and exchange wallets, and the reason says so.

CoinGecko's honeypot field is `unknown` on Solana. Holder counts and the top-holder list are in beta. Those are stored as unverifiable. They are never turned into "not a honeypot" or "safe".

The verdict is Avoid when a hard rule trips, Caution when a medium rule trips or when mint and freeze authority could not be checked, and Watch only when those authorities came back clear and no medium rule tripped. Watch still carries the unverifiable honeypot note.

The memo is a list of sentences. Each sentence that states a figure names the ledger row and the JSON path. The verifier drops the sentence when the value is not at that path, when any other number in the sentence is absent from that raw response, when the sentence says the token is safe, or when it names a different verdict. Gemini (`GEMINI_API_KEY`, model `gemini-3.5-flash-lite`) writes the sentences when the key is set. If the key is missing or the request fails for a temporary reason, the same sentences are filled from the rules. A 404 that says the model is not available stops the scan and logs `Gemini config error` instead of pretending the template was a successful Gemini memo. The published memo always starts with the rule verdict and "Not financial advice."

Data by CoinGecko API. On-chain pool and token data is indexed by GeckoTerminal.

## How Solana is used

Solana is the chain being scanned. CoinGecko's network id for it is `solana`. Each call is a Solana DEX pool: a pool address plus the base token's mint address. Token info, top holders, trades, and candles are looked up by that mint or that pool address.

The wallet page (`/wallet`) reads SPL token balances with `getTokenAccountsByOwner` on a public RPC (`SOLANA_RPC_URL`). Phantom can be connected through `@solana/wallet-adapter`. The adapter is used only to read `publicKey`. The page does not request a signature and does not send a transaction. Paste an address if Phantom is not installed. The scan looks up at most `WALLET_MAX_TOKENS` mints (default 15).

This project does not send a trade.

## If a scan fails

- The summary says the tier is `keyless` and calls were written: that run is complete. Add the Analyst key when you want token info, trades, candles, megafilter, and top holders.
- `429` after several retries: the public API is busy. Wait a minute and run `npm run scan` again. The client already pauses between calls.
- `401` on the first call, and you did set a key: the key was rejected. Check that the Analyst key is in `COINGECKO_PRO_API_KEY` and the Demo key is in `COINGECKO_DEMO_API_KEY`, with no quotes and no spaces inside the value. Do not paste the key into an issue or a chat.
- `TURSO_AUTH_TOKEN is required`: you set the database URL but not the token. Set both, or clear both to use the local file.
- The job says `Refusing to scan in CI because TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` is not set: add that secret. A local `npm run scan` still uses `data/ledger.db` when those are blank.
- The job says `Gemini config error`: the model id is retired. The default is `gemini-3.5-flash-lite`.

## What this is not

Tail Sentinel does not place trades and does not emit buy or sell signals. The only verdicts are Watch, Caution, and Avoid. The track record page counts grades that the scheduled job stored. It does not fill numbers in by hand. A wallet verdict is the same kind of call: Watch, Caution, or Avoid, and only after a real CoinGecko response. Without that response the page says the token was not graded.
