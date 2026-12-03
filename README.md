# Tail Sentinel

Tail Sentinel is an autonomous scout for brand-new Solana pools. Every 15 minutes it reads CoinGecko’s onchain API, stores each raw response in an evidence ledger, and publishes a Watch, Caution, or Avoid call. A memo is kept only when every number in it matches a saved response. One hour, six hours, and twenty-four hours later it grades that call against a fresh CoinGecko read. It never trades.

**Live:** [tail-sentinel.vercel.app](https://tail-sentinel.vercel.app) · [Track record](https://tail-sentinel.vercel.app/track-record) · [Wallet](https://tail-sentinel.vercel.app/wallet) · Telegram [@TailSentinelBot](https://t.me/TailSentinelBot)

**Data by CoinGecko API**

Not financial advice. Tail Sentinel never trades.

Built in December 2026.

## What it looks like

These are the keyless demo on 3 December 2026, not mockups. The feed and the call are the committed snapshot of real CoinGecko scans. That snapshot has no grades yet, so the track record shows its empty state. The wallet shot is a read-only scan of a public Solana address on the public RPC. No CoinGecko key was set, so those tokens are not graded.

![Feed of the demo snapshot, last scan 2026-12-02 21:17 UTC](docs/screenshots/feed.png)

![TERMINUS call with the receipts drawer open on a saved megafilter response](docs/screenshots/call-detail.png)

![Track record empty state. This snapshot has no grades.](docs/screenshots/track-record.png)

![Read-only wallet scan. No CoinGecko key, so these balances are not graded.](docs/screenshots/wallet.png)

## Architecture

```mermaid
flowchart TD
  cron[GitHub Actions cron] --> scan[npm run scan]
  scan --> cg[CoinGecko onchain API]
  scan --> jup[Jupiter Price API v3]
  cg --> ledger[(Evidence ledger)]
  jup --> ledger
  ledger --> rules[Risk rules]
  rules --> memo[Gemini or the rule template]
  memo --> verify[Verifier]
  verify --> calls[Saved calls]
  calls --> site[Next.js site on Vercel]
  calls --> tg[Telegram @TailSentinelBot]
  grade[npm run grade at 1h, 6h, 24h] --> cg
  grade --> ledger
  site --> wallet[/wallet]
  wallet --> rpc[Solana RPC getTokenAccountsByOwner]
  wallet --> cg
  wallet --> jup
```

The browser never receives `COINGECKO_PRO_API_KEY`, `GEMINI_API_KEY`, `TURSO_AUTH_TOKEN`, or `TELEGRAM_BOT_TOKEN`. Those are read on the server or in GitHub Actions.

## How CoinGecko API is used

The client calls `https://api.coingecko.com/api/v3` with no key, or with `x-cg-demo-api-key` when `COINGECKO_DEMO_API_KEY` is set. An Analyst key in `COINGECKO_PRO_API_KEY` is sent as `x-cg-pro-api-key` to `https://pro-api.coingecko.com`. The key is a header, never a query parameter.

| Endpoint | When | What it is for |
| --- | --- | --- |
| `GET /onchain/networks/solana/new_pools` | Every scan. Works with no key. | Pools created in the past 48 hours. This is the candidate list when megafilter is off or empty. |
| `GET /onchain/pools/megafilter` | Analyst key only. | Solana pools from the last 6 hours with at least $5,000 liquidity and $10,000 of 24h volume. Empty or refused results fall back to new pools. |
| `GET /onchain/networks/solana/tokens/{mint}/info` | Demo or Analyst key. | GT score, mint authority, freeze authority, honeypot flag, holder counts. |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders` | Analyst key. | Largest holder shares. Holder data is in beta and includes pool wallets. |
| `GET /onchain/networks/solana/pools/{pool}/trades` | Demo or Analyst key. | Recent trades, used for a one-sided window. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/minute` | Demo or Analyst key. | One hour of 5-minute USD candles for the base token. |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Wallet page, Demo or Analyst key. | Top pools for a mint the wallet holds. The first pool goes through the same rules. |
| `GET /onchain/networks/solana/pools/{pool}` | Grader, when a key is set. | The pool again at 1h, 6h, and 24h, so the grade uses a new price and a new reserve. |

A 401 or 403 that says the plan cannot call that endpoint is a skip, not a fake number. A 429 or a 5xx is retried. The raw body, including an error body, is stored when CoinGecko sent one.

**Evidence ledger.** Each response is one row: endpoint, query, time, HTTP status, the raw JSON, and a sha256. Call rows point at those ids. The website’s receipts drawer opens the saved body at the JSON path cited by a reason or a memo sentence.

**Verifier.** Gemini (`gemini-3.5-flash-lite`) writes the memo when `GEMINI_API_KEY` is set. Otherwise a template fills the same sentences from the rules. A sentence is dropped when its number is not at the cited path, when any other number in the sentence is absent from that raw response, when it says the token is safe, or when it names a different verdict. The published memo starts with the rule verdict and “Not financial advice.” The Grounded badge is the verified count. A 404 that says the Gemini model is gone stops the scan instead of publishing a template as if it were the model.

## How Solana is used

Solana is the chain. CoinGecko’s network id is `solana`.

- **New pools** come from CoinGecko’s onchain API (`new_pools`, and megafilter when an Analyst key is set). Each call is a Solana pool address plus the base mint.
- **Wallet scan** (`/wallet`) uses `@solana/wallet-adapter` with Phantom. The adapter is asked only for `publicKey`. You can paste an address instead. The page does not request a signature and does not send a transaction.
- **Balances** are `getTokenAccountsByOwner` on a public Solana RPC (`SOLANA_RPC_URL`, default `https://api.mainnet-beta.solana.com`), for the Token program and Token-2022. At most 15 non-zero SPL balances are looked up.
- **Jupiter** Price API v3 (`https://lite-api.jup.ag/price/v3?ids=...`, no key) is stored in the ledger and compared with the CoinGecko price. A gap wider than 5% is a Caution reason. A mint Jupiter does not list is left blank.
- **Solscan** links on the call page open the mint. GeckoTerminal links open the pool.

## Grading rules

Verdicts are only Watch, Caution, and Avoid. Nothing in the rules says a token is safe.

**Avoid** when a hard rule trips: liquidity under $1,000, mint authority still enabled, freeze authority still enabled, CoinGecko’s honeypot flag true, the top 10 holder share above 80%, or developer holding above 20%.

**Caution** when a medium rule trips or when mint and freeze authority could not be checked. Medium rules include liquidity under $10,000, a pool younger than 30 minutes, a low GT score, a thin holder count, a top-10 share above 40%, developer holding above 10%, very few unique traders, a one-sided trade window, a sharp move on a thin book, a candle window that drops hard, and a CoinGecko-versus-Jupiter gap wider than 5%.

**Watch** only when mint and freeze authority came back clear and no medium or hard rule tripped. Honeypot status on Solana is usually `unknown`. That stays unverifiable on the call. It is not treated as “not a honeypot,” and it does not by itself force Caution.

**Later grades.** At 1 hour, 6 hours, and 24 hours the grader fetches the pool again. Avoid or Caution is correct when the measured price fell by at least 50% or the measured liquidity fell by at least 50%. Watch is correct when liquidity was measured and did not fall by 50%. A horizon with no usable series is unavailable and is left out of the hit rate. The track record page counts those rows. It does not fill numbers in by hand.

## Safety

Tail Sentinel does not place trades and does not emit buy or sell signals. The only verdicts are Watch, Caution, and Avoid. The wallet page is read-only: a pasted address or a Phantom public key, then `getTokenAccountsByOwner`. No signature, no transaction. A wallet verdict is shown only after a real CoinGecko response. Without that response the page says the token was not graded.

## Setup

Node.js 22 is what GitHub Actions uses. Node.js 20 or newer works locally.

```bash
git clone https://github.com/bdittyy/tail-sentinel.git
cd tail-sentinel
npm install
cp .env.example .env
npm test
npm run dev
```

Open http://localhost:3000. With `.env` left blank, the site is in demo mode (next section).

A local scan, still with no keys:

```bash
npm run scan
```

That prints `ledger: local file` and writes `data/ledger.db`, which is gitignored. In GitHub Actions a missing `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` stops the job, because the runner would otherwise delete the file and still look green.

To point Telegram at the deployed site, after `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `VERCEL_URL` are set:

```bash
npm run telegram:set-webhook
```

The bot answers `/start`, `/help`, `/latest`, `/call`, `/track`, and `/about`. Commands with an `@TailSentinelBot` suffix work. If `TELEGRAM_CHANNEL_ID` is set, each new call is posted there.

## Environment variables

Copy `.env.example` to `.env`. A blank value means “not set.” Never commit `.env`. On GitHub, secrets go under **Settings → Secrets and variables → Actions**. On Vercel, the same names are server environment variables, not `NEXT_PUBLIC_` ones.

| Variable | Required? | Where |
| --- | --- | --- |
| `COINGECKO_PRO_API_KEY` | No. Analyst key. Header `x-cg-pro-api-key`. Unlocks megafilter, top holders, and the keyed endpoints. | `.env`, GitHub secret, Vercel |
| `COINGECKO_DEMO_API_KEY` | No. Used only when the Pro key is blank. Header `x-cg-demo-api-key`. | `.env`, GitHub secret, Vercel |
| `COINGECKO_MIN_INTERVAL_MS` | No. Default 8000 keyless, 2100 demo, 150 pro. | `.env` or a GitHub variable |
| `COINGECKO_CACHE_TTL_MS` | No. Default 0. | `.env` or a GitHub variable |
| `COINGECKO_MAX_RETRIES` | No. Default 4 extra tries after a 429 or a 5xx. | `.env` or a GitHub variable |
| `SCAN_MAX_CANDIDATES` | No. Default 5. Range 1–20. | `.env` or a GitHub variable |
| `SOLANA_NETWORK` | No. Default `solana`. | `.env` or a GitHub variable |
| `SOLANA_RPC_URL` | No. Default `https://api.mainnet-beta.solana.com`. | `.env`, optional on Vercel |
| `WALLET_MAX_TOKENS` | No. Default 15. Range 1–50. | `.env`, optional on Vercel |
| `JUPITER_PRICE_URL` | No. Default `https://lite-api.jup.ag/price/v3`. No key. | `.env`, optional on Vercel |
| `DEMO_MODE` | No. `1` forces the committed snapshot even if Turso is set. | `.env` or Vercel |
| `GEMINI_API_KEY` | No. Blank uses the rule template. | `.env`, GitHub secret, Vercel |
| `GEMINI_MODEL` | No. Default `gemini-3.5-flash-lite`. | `.env`. The workflow sets this. |
| `TURSO_DATABASE_URL` | No locally. Required for the scheduled job. `libsql://...turso.io` | `.env`, GitHub secret, Vercel |
| `TURSO_AUTH_TOKEN` | Required together with the URL. | `.env`, GitHub secret, Vercel |
| `TELEGRAM_BOT_TOKEN` | No. Server only. | `.env`, GitHub secret, Vercel |
| `TELEGRAM_WEBHOOK_SECRET` | No. Checked on `POST /api/telegram`. | `.env`, Vercel |
| `TELEGRAM_CHANNEL_ID` | No. When set with the bot token, new calls are posted there. | `.env`, GitHub secret, Vercel |
| `VERCEL_URL` | No. Used only by `npm run telegram:set-webhook`. | `.env` |

## Keyless demo mode

The site works with no API keys and no database.

Leave `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` blank, or set `DEMO_MODE=1`, then run `npm run dev`. The pages read `src/lib/fixtures/demo-snapshot.json` and show a Demo data banner. That file is an export of real ledger rows (`npm run export-snapshot`, or **Actions → Refresh demo snapshot**). It is not a hand-edited example and it does not contain synthetic grades. Filters with no calls in the file say so.

`npm run scan` with no CoinGecko key still runs. It uses the public new-pools endpoint and a local SQLite file. Token info, trades, candles, megafilter, and top holders are skipped, because CoinGecko returns 401 for them without a key. Those calls stay Caution, because mint and freeze authority were not checked.

The wallet page still calls the public Solana RPC and Jupiter with no key. It says when CoinGecko token info was not requested, and it does not invent a verdict.

The production site at [tail-sentinel.vercel.app](https://tail-sentinel.vercel.app) is not this snapshot. It reads the live Turso ledger.

## Schedule

`.github/workflows/scan.yml` is on the default branch `main`. The workflow is active. `permissions: contents: read` is enough for a read-only job. The cron expression that shipped on 2 December 2026 was valid (`*/15 * * * *`).

GitHub’s run list for that workflow, from the moment the repository was created (`2026-12-02T20:19:35Z`) through the check on 3 December, contains manual `workflow_dispatch` runs and no `schedule` event. Manual scans succeeded, so Actions is enabled and the job itself runs. GitHub delays scheduled workflows when Actions is busy, and it drops ticks that land on the crowded minutes at the start of the hour rather than queueing them. `*/15` hits `:00` every hour. A new public repository often sees that delay for the first hours. There is no in-repo flag that forces the first delivery.

The cron is now `7,22,37,52 * * * *`: still every 15 minutes, off those crowded minutes. Widen it to `7,37 * * * *` if GitHub warns about Actions minutes. To scan before the next tick: **Actions → Scan → Run workflow**.

**Data by CoinGecko API.** On-chain pool and token data is indexed by GeckoTerminal.

Not financial advice. Tail Sentinel never trades. Built in December 2026.
