# 🛡️ Cek Dulu AI Wallet Bodyguard — Cek Sebelum Sign

**Paste a token, link, wallet, X account, or suspicious chat — get the risk explained in plain Indonesian before you connect, sign, claim, or transfer. Wallet checks include public transaction history; X checks include archived username-change history.**

Indonesia has one of the largest retail crypto communities in the world, and most new
buyers meet tokens through Telegram/X hype with zero safety checks. Existing token
scanners are English-only and full of jargon. **Cek Dulu** ("check first") fixes that:
paste a Solana contract address, get one verdict screen — 🟢 Relatif Aman /
🟡 Waspada / 🔴 Bahaya — with every reason explained in everyday Indonesian.

## AI Wallet Bodyguard MVP

The same input now auto-detects five object types:

- **Solana token/link** — the original 10-check onchain audit.
- **Claim/airdrop link** — lookalike-brand domains, shorteners, risky TLDs, non-HTTPS, punycode, IP hosts, and claim/connect paths.
- **Wallet + transaction history** — Solana/EVM format and burn-address checks,
  plus the latest public transactions: Solana via the official public
  JSON-RPC (`getSignaturesForAddress`), Ethereum via the public Blockscout
  indexer API (other EVM chains are not read and are labeled as such).
  Unknown Solana mints fall back to the wallet view. Approval history is
  explicitly not covered yet.
- **X account + username history** — paste `@username` or an x.com profile/status
  link to see archived former usernames and how many changes were observed,
  from the third-party public archive memory.lol (no X scraping; X offers no
  official username-history API). Public archive access is limited, so
  "no record" is never presented as "never changed name" and counts are
  labeled as observed minimums.
- **Chat/DM text** — seed/private-key and OTP/PIN requests, APK installs, guaranteed-profit claims, urgency, fake admin/support, transfer-first and connect/sign/claim pressure.

Every result returns a score, Indonesian reasons, a plain-language summary,
next safe steps, coverage/limits, and the existing shareable PNG/text card.
The bodyguard is a deterministic, auditable rule engine (no wallet connection,
no seed/private-key collection, no fabricated reputation). A clean pattern scan
is capped at “verify first”, never sold as guaranteed safe.

## Why this is not a reskin

A generic "token checker" clone would ask for a contract address in English and
show a score. That is not how tokens actually reach Indonesian retail buyers, so
Cek Dulu is built around how they really spread:

- **Tokens arrive as links, not addresses.** In Indonesian Telegram and WhatsApp
  groups, a token is shared as a DexScreener / pump.fun / Jupiter link, often
  forwarded with hype text around it. Cek Dulu accepts those links as-is —
  including DexScreener pair links, which contain a *pool* address that must be
  resolved to the token mint — plus Birdeye/Solscan links and raw chat text.
  A first-time buyer never has to know what a "mint address" is.
- **The verdict must travel back into the group.** The output is a shareable
  verdict card (1200×630 PNG, generated on-device) plus copy-ready Indonesian
  text, made to be forwarded into the same WhatsApp/Telegram/X thread where the
  hype started. One person checks, the whole group sees the warning.
- **Plain Indonesian, honest limits.** Every check is explained the way you'd
  explain it to a coworker ("pembuatnya masih bisa mencetak token baru"), and
  the score openly states its coverage and blind spots (see
  [Score limits](#score-limits-read-before-trusting-the-verdict)) instead of
  pretending a number is truth. Green is never sold as "safe to buy".
- **Real, stable examples.** In live mode the example chips are real tokens
  (JUP, BONK, SOL, and USDC as a teaching case for score limits), verified
  against the CoinGecko onchain API — not fictional demo coins.

Built for the **CoinGecko × Superteam Solana Hackathon (December 2026), Consumer Apps track**.
The whole app was built during the hackathon window, starting 11 December 2026.
(The scoring approach was inspired by the author's earlier token-launch-radar research
project; this codebase, UI, and CoinGecko integration are new.)

- **Live demo:** https://cek-dulu-two.vercel.app (live mode, real CoinGecko data — verified 11 Dec 2026: Wrapped SOL scored 81/100 Relatif Aman)
- **Video demo (1:49):** https://youtu.be/6BDhuMPeZ8c

## Screenshots

| Home (paste address **or link**) | 🟢 Relatif Aman (99/100) | 🟡 Waspada (53/100) | Shareable verdict card |
|---|---|---|---|
| ![Home](docs/screenshots/1-beranda.png) | ![Aman](docs/screenshots/2-vonis-aman.png) | ![Waspada](docs/screenshots/3-vonis-waspada.png) | ![Kartu vonis](docs/screenshots/5-kartu-vonis.png) |

> Screenshots above use the built-in **demo mode** with clearly labelled fictional
> example tokens. With a CoinGecko API key configured on the server, the same screens
> show live onchain data for any Solana token address.

## How it works

1. User pastes a Solana contract address **or a DexScreener / Jupiter / pump.fun /
   Birdeye / Solscan link** (or taps a real example token). DexScreener pair links
   are resolved to the token mint via DexScreener's public API.
2. The server proxy queries CoinGecko's onchain Solana endpoints (key stays
   server-side), plus two free public sources: **Solana RPC**
   (`getAccountInfo` jsonParsed — token program, authorities, Token-2022
   extensions) and the **RugCheck public report** (LP locked/burned %,
   lockers + unlock dates, mutable metadata).
3. Ten checks are scored 0–100 and translated into plain Indonesian:
   pool liquidity, pool age, mint authority, freeze authority,
   top-10 holder concentration, 1-hour sell pressure, GT Score,
   **LP locked/burned**, **mutable metadata**, and **Token-2022 extensions**
   (transfer fee/hook, permanent delegate, non-transferable, default-frozen).
4. One verdict screen: score ring, price / 24h / holders, the ten reasons,
   a **data-coverage bar** (how many of the 10 checks actually had data), an
   **audit detail panel** (source + fetch timestamp + Solana slot per check), and a
   **shareable verdict card** (PNG) + copy-ready text for WhatsApp/Telegram/X.
   Results have deep links (`?q=<address>`) so a shared verdict reopens directly.

The score and verdict are **our own calculation** from CoinGecko data — they are not
an official CoinGecko rating, and the UI says so. Missing data is shown as
"tidak tersedia" (not available) and excluded from the score; nothing is fabricated.

## Score limits (read before trusting the verdict)

The score is a screening aid with known blind spots, stated in the UI itself:

- **Coverage gate:** the score is scaled from the data that exists, so a token
  known only by its liquidity could scale to 100. To prevent that, a green
  verdict is **withheld when coverage is under 60/100 points** of checks, and
  every result shows its coverage (e.g. "8 dari 10 pemeriksaan") and confidence.
- **Pool age ≠ token age:** age is measured on the most liquid pool. Old tokens
  (SOL, USDC) often have brand-new pools and lose points here — verified live
  on 11 Dec 2026 (top wSOL pool was 5 days old).
- **Holder concentration** excludes wallets CoinGecko labels as LP, but
  unlabeled exchange/treasury wallets still count, so big established tokens
  can look "concentrated".
- **Stablecoins** (USDC/USDT) keep mint/freeze authority by design for
  compliance, so they score yellow. USDC is included as a live example
  precisely to teach this limit (47/100 Waspada on 11 Dec 2026).
- **LP lock / metadata** come from RugCheck's public report and can lag or
  miss pools/lockers; tokens with no RugCheck market (SOL, USDC) show LP as
  "data kosong" and are not punished for it. Token-2022 extensions come
  straight from Solana RPC; regulated stablecoins legitimately use some of
  them (permanent delegate, close authority) for compliance.
- The score does **not** check wash trading, insider/bundler networks, or
  team reputation. Green means "passed the
  first screen", never "guaranteed safe or profitable".

## How CoinGecko API is used

CoinGecko is the core data source — without it there is no product. Server-side calls
(base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`):

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}/info` | Name, symbol, logo, GT Score, mint/freeze authority, holder count |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Price, 24h change, top pool liquidity (`reserve_in_usd`), pool age (`pool_created_at`), 1h buy/sell transactions |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Top-10 holder concentration (% of supply) |

Attribution ("Data onchain oleh CoinGecko") is shown in the UI footer.
Responses are cached for 60 seconds per address and rate-limited per IP to respect API limits.
The API key lives only in the server environment (`.env` / hosting env vars) and is
never sent to the browser, logged, or committed to this repo.

**Demo mode:** with no API key configured (or `MOCK=1`), the app runs on three clearly
labelled fictional example tokens so anyone can try the full flow, and refuses to
invent verdicts for other addresses. **Live mode** example chips are real, stable
tokens (JUP, BONK, SOL, USDC) whose verdicts are computed live on click —
verified against the CoinGecko API on 11 Dec 2026 (JUP 84, SOL 81, BONK 75,
USDC 47; scores move with the market and are not promised).

## How Solana is used

The app is Solana-native: it accepts Solana token mint addresses (base58, validated
client- and server-side), reads Solana onchain DEX pool data through CoinGecko's
`solana` network endpoints, and evaluates Solana-specific risks that matter before a
swap — mint authority (can supply be inflated?), freeze authority (can your tokens be
frozen?), pool liquidity/age on Solana DEXes, and holder concentration.

## Run locally

Requirements: Node.js ≥ 18. No dependencies to install.

```bash
git clone <this-repo>
cd cek-dulu
cp .env.example .env   # then put your CoinGecko API key in .env (optional)
npm start              # http://localhost:3000
```

- Without a key in `.env`, the app starts in **demo mode** with example tokens.
- With `COINGECKO_API_KEY` set, it serves live CoinGecko data.
- `npm run dev` forces demo mode. `npm test` runs the scoring tests.

Environment variables (see `.env.example` — never commit a real key):

| Variable | Required | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | For live data | CoinGecko API key (server-side only) |
| `PORT` | No | Port to listen on (default 3000) |
| `MOCK` | No | `MOCK=1` forces demo mode |

## Deploy

The app is a zero-dependency Node server plus static files, so it deploys anywhere:

**Render / Railway / Fly.io (recommended, runs `server.js` as-is)**
1. Connect this repo, start command `npm start`.
2. Set environment variable `COINGECKO_API_KEY` in the dashboard.
3. Deploy — the platform provides `PORT` automatically.

**Vercel**
1. Import this repo (static output `public/`, serverless functions in `api/` are included).
2. Set `COINGECKO_API_KEY` in Project Settings → Environment Variables.
3. Deploy.

After deploying, verify: home page loads, an example token returns a verdict,
`/api/health` reports `"mode":"live"`, and a real Solana mint address returns live data.

## Project structure

```
public/index.html   Mobile-first UI (single file, no build step) + verdict-card canvas
server.js           Zero-dependency Node server: static files + /api proxy
api/                Vercel serverless adapters (same logic)
lib/parse.js        Link parser: DexScreener/Jupiter/pump.fun/Birdeye/Solscan/chat text
lib/coingecko.js    CoinGecko onchain Solana client (server-side only)
lib/score.js        Verdict scoring, coverage gate, stated score limits
lib/handler.js      Input resolution, caching, demo/live switch
lib/examples.js     Real stable example tokens (live) / fictional ones (demo)
lib/mock.js         Labelled fictional example tokens for demo mode
test/               Scoring + parser tests (npm test)
docs/screenshots/   README screenshots
```

## Roadmap

- "Token baru hari ini" feed of newly created Solana pools with instant verdicts
- Telegram bot version for Indonesian trading groups (paste link, get verdict card)
- Locked-liquidity and wash-trading signals to shrink the score's blind spots

## Disclaimer

Cek Dulu is a screening aid, **not financial advice**. A green verdict is not a
guarantee of profit or safety. Always do your own research before buying any token.

## License

MIT
