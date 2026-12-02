# Tail Sentinel

An always-on scout for brand-new Solana pools. It pulls onchain data from the CoinGecko API, saves every response in an evidence ledger, and (in later steps) writes a memo where each number has to match that saved response. It re-checks its own calls afterward and publishes the track record.

This repository is the foundation: the scanner, the ledger, and a schedule. It does not trade, and it does not tell you to buy or sell.

**Data by CoinGecko API**

Not financial advice.

Built from scratch for the CoinGecko Long Tail hackathon (December 2026). It is not a Builder Kit recipe.

## What works today

One command asks CoinGecko for the latest Solana pools and stores the raw response.

- No API key: the public keyless API is used. New pools work. Token info, megafilter, and top holders are skipped, because CoinGecko refuses them without a key (token info) or without an Analyst plan (megafilter and top holders).
- Demo key: token info is fetched for each selected pool's base token.
- Analyst / Pro key: megafilter chooses the candidates when it returns pools, and top holders are fetched too.
- Every response is a row in the ledger: endpoint, query, time, HTTP status, raw JSON, and a sha256. The same response is not stored twice.

Verdicts (Watch / Caution / Avoid), the memo verifier, the website, and Telegram come later. Nothing here places an order.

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

Leave `.env` as copied to run with no key. The scan prints a short summary. A good run says `pools found:` is more than 0 and `ledger rows written:` is at least 1.

The ledger file is `data/ledger.db`. It stays on this computer. It is listed in `.gitignore`, so `git status` will not show it and it will not be committed.

Run the tests again any time with:

```bash
npm test
```

## Schedule

GitHub Actions runs `npm run scan` every 15 minutes (`.github/workflows/scan.yml`). You can also run it by hand from the Actions tab with "Run workflow". GitHub only runs that timer from the default branch (`main`), so it starts after this workflow is merged. Until then, `npm run scan` on your machine is the run that fills the ledger.

With no secrets, that job uses the keyless API. The database it writes lives only on the temporary runner and is deleted when the job finishes. The summary says so. To keep rows from one run to the next, create a free Turso database and add the two secrets in the next section. The scanner uses `@libsql/client`, so the same code talks to the local file or to Turso.

If GitHub emails you that Actions minutes are running low, open `.github/workflows/scan.yml` and change `*/15 * * * *` to `*/30 * * * *`.

## Environment variables

Copy `.env.example` to `.env` for scans on your machine. For the schedule, add secrets in GitHub: repository **Settings → Secrets and variables → Actions → New repository secret**. Names must match exactly. Variables that are not secret (the candidate cap, the network id) can be Actions **variables** instead of secrets.

Later, when the site is deployed, put the same names in the Vercel project under **Settings → Environment Variables**. Do not put them in a `NEXT_PUBLIC_` variable. The key must stay on the server.

| Variable | Needed now? | Where |
| --- | --- | --- |
| `COINGECKO_PRO_API_KEY` | No. Add it for token info, megafilter, and top holders. This is the Analyst key from https://tally.so/r/4arjxO | `.env` on your machine, GitHub Actions secret, later Vercel |
| `COINGECKO_DEMO_API_KEY` | No. Used only when the Pro key is blank. Unlocks token info. | Same three places |
| `TURSO_DATABASE_URL` | No for a local scan. Required if the scheduled job should keep history. Looks like `libsql://your-db-your-org.turso.io` | `.env`, GitHub Actions secret, later Vercel |
| `TURSO_AUTH_TOKEN` | Required together with the URL. Turso shows it when you create the database. | `.env`, GitHub Actions secret, later Vercel |
| `SCAN_MAX_CANDIDATES` | No. Default 5. Allowed range 1–20. | `.env` or a GitHub Actions variable |
| `COINGECKO_MIN_INTERVAL_MS` | No. Default 8000 (keyless), 2100 (demo), 150 (pro). | `.env` or a GitHub Actions variable |
| `COINGECKO_CACHE_TTL_MS` | No. Default 0 (off). | `.env` or a GitHub Actions variable |
| `COINGECKO_MAX_RETRIES` | No. Default 4 extra tries after a 429 or a 5xx. | `.env` or a GitHub Actions variable |
| `SOLANA_NETWORK` | No. Default `solana`. | `.env` or a GitHub Actions variable |

Nothing else is read. A blank secret is the same as leaving it out: the scan still runs.

## How the pieces fit

```
scripts/scan.ts          the command `npm run scan`
src/lib/coingecko/       HTTP client: keyless, Demo, or Pro, with retries and a rate gap
src/lib/ledger/          evidence rows in SQLite or Turso
src/lib/scan/            one cycle: pools, then token info, then top holders
src/lib/config.ts        reads environment variables (server only)
```

A Next.js app can be added beside this without moving the scanner. Put pages in `app/` and import server code from `src/lib`. The path alias `@/*` already points at `src/*`. Do not import `src/lib/config.ts` or the CoinGecko client from a Client Component. That is the rule that keeps the API key off the website.

## How CoinGecko API is used

The scanner calls the CoinGecko onchain REST API. A key, when one is set, is sent only as a header (`x-cg-demo-api-key` on `api.coingecko.com`, or `x-cg-pro-api-key` on `pro-api.coingecko.com`). It is never put in the URL.

Calls this version knows how to make:

- `GET /onchain/networks/solana/new_pools` on every run. Works with no key. Pools created in the past 48 hours, 20 per page, with the base token, quote token, and DEX included.
- `GET /onchain/networks/solana/tokens/{mint}/info` for each selected base token when a Demo or Analyst key is set. This is the token security and holder metadata (GT score, mint and freeze authority, holder counts). The public API returns 401 for it with no key, and the scanner does not keep calling it after that.
- `GET /onchain/pools/megafilter` when `COINGECKO_PRO_API_KEY` is set. Filters to Solana pools created in the last 6 hours with at least $5,000 liquidity and $10,000 of 24 hour volume. If it returns nothing or the plan refuses it, the new-pools list is used instead.
- `GET /onchain/networks/solana/tokens/{mint}/top_holders?holders=max` when that same Pro key is set. Analyst plan and above. A refusal skips the rest of the holder calls for that run.

Failed requests (429 and 5xx) are retried with a pause. Other errors are stored when CoinGecko sent a body, then the scan moves on. One bad token does not cancel the run. A failure of the new-pools call does cancel it, because there is nothing to inspect.

The ledger is the record those later checks will trust. A number that is not in a stored response will be dropped. This version does not write the memo yet. It only collects the responses.

Data by CoinGecko API. On-chain pool and token data is indexed by GeckoTerminal.

## How Solana is used

Solana is the chain being scanned. CoinGecko's network id for it is `solana`. Each row is a Solana DEX pool: a pool address plus the base token's mint address. Token info and top holders are looked up by that mint.

This version only reads public market data. It does not send a transaction, connect a wallet, or sign anything. A later version is planned to scan a wallet in read-only mode and to compare a Jupiter quote with the CoinGecko price. Neither of those will send a trade.

## If a scan fails

- The summary says the tier is `keyless` and pools were found: you are done for this step. Add a key later when you want token info.
- `429` after several retries: the public API is busy. Wait a minute and run `npm run scan` again. The client already pauses between calls.
- `401` on the first call, and you did set a key: the key was rejected. Check that the Analyst key is in `COINGECKO_PRO_API_KEY` and the Demo key is in `COINGECKO_DEMO_API_KEY`, with no quotes and no spaces inside the value. Do not paste the key into an issue or a chat.
- `TURSO_AUTH_TOKEN is required`: you set the database URL but not the token. Set both, or clear both to use the local file.
- The GitHub job is green but the history never grows: the Turso secrets are not set, so each run's database is deleted with the runner. Add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.

## What this is not

Tail Sentinel does not place trades and will not emit buy or sell signals. The only verdicts it will grow into are Watch, Caution, and Avoid. Track-record numbers, when that page exists, will be counts from this ledger and nothing filled in by hand.
