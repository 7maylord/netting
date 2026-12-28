# Netting frontend

Next.js (App Router) site for Netting, with API routes. pnpm, Privy sign-in, Zama SDK in the browser, optional Supabase.

```sh
cd frontend
pnpm install
cp .env.example .env.local   # fill in what you have
pnpm dev                     # http://localhost:3000
```

Checks: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`. The tests and scripts need Node 22.18 or later. The tests also check the design rules at the top of [globals.css](app/globals.css): shared spaces and corners, and words and edges that can be seen.

## Clearing bot

```sh
pnpm clear:once --dry-run    # print the loops that can be cleared; sends nothing
pnpm clear:once              # clear one round of loops
```

Both need `CLEARER_PRIVATE_KEY` in `.env.local`: the key of the wallet that the contract names as its clearer. With it the bot opens the sealed codes (lib/keys.ts), so it knows that one code owes another, not which firms they are. It picks loops shortest first, with each invoice used once, and calls `clear` for each. It never clears the same loop twice. It exits with code 1 if a loop failed.

The site runs the same code (`POST /api/clearing`) right after an invoice is accepted. GitHub runs it on a timer ([clearing-bot.yml](../.github/workflows/clearing-bot.yml)) for loops that the site missed, with the repository secrets `CLEARER_PRIVATE_KEY` and `BSC_TESTNET_RPC`. The contract address is in that file: change it after a redeploy.

Limit: the bot cannot see that an invoice is already at 0, so a different loop through that invoice can cost gas and move nothing.

## Smoke test on testnet

```sh
pnpm smoke                   # about 3 minutes
```

It runs the site's own engine and routes as three firms in three browsers would. They open accounts, bill each other in a loop, have it cleared, pay, share an invoice and run a group buy. Every number is checked, and so is what each firm and a stranger can see. It needs `CLEARER_PRIVATE_KEY`, which pays for all of it, and three test keys in `.env.test.local`: `TEST_PK_A`, `TEST_PK_B` and `TEST_PK_C`. It closes its invoices at the end.

## Modes

- **Demo** (no contract addresses set): the rules of `Netting.sol` and `GroupBuy.sol` run in the browser, with five example firms. Switch firm at the top right: each sees only its own partners. Amounts are kept apart and come out only for a firm the contract would allow. Data stays in `localStorage`; "Put the demo back to the start" resets it.
- **Live** (all three addresses set): BSC testnet. Amounts are encrypted and decrypted in the browser with `@zama-fhe/sdk`. Sign in with Privy. One signature makes the firm's keys (lib/keys.ts), and the wallets it uses with each partner come from them (lib/book.ts). The server pays the gas of those wallets.

## Environment

| Variable | Needed for | Where it comes from |
|---|---|---|
| `NEXT_PUBLIC_PRIVY_APP_ID` | Privy sign-in | dashboard.privy.io. Add your site URL to the app's allowed origins. |
| `NEXT_PUBLIC_PAY_TOKEN`, `NEXT_PUBLIC_NETTING`, `NEXT_PUBLIC_GROUP_BUY` | Live mode | `contracts/deployments/97.json` after `forge script script/Deploy.s.sol` |
| `NEXT_PUBLIC_BSC_TESTNET_RPC` | Optional | Any BSC testnet RPC |
| `CLEARER_PRIVATE_KEY` | Live mode: gas for every firm's wallets, and finding loops | The key given to `Deploy.s.sol`. Its wallet needs test BNB |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` | Shared firm names and pool names | Supabase project settings; `openssl rand -base64 32` |

Supabase: run `supabase/migrations/20261222000000_netting.sql` in the SQL editor. The database holds no amounts.

## Pages

| Route | What it does |
|---|---|
| `/` | Story, draw-the-loop demo, who can read what |
| `/onboard` | Sign in, unlock, open the account, choose on clearing, test money |
| `/ledger` | Receivables and payables, show every amount, invoices shared with you |
| `/invoice/new`, `/invoice/[id]` | Bill a firm; accept, reject, close, share, show amounts |
| `/market`, `/market/new`, `/market/[id]` | Group buys: open, join with a sealed order, change, cancel, close, reveal tier, issue invoices |
| `/concord` | Your partners and invoices as a graph, the clearing switch, the loops you were in |
| `/settle` | Account balance, money in and out, pay what is left |
| `/privacy` | What stays hidden and who can see it |

## API routes

| Route | Purpose |
|---|---|
| `GET /api/health` | Which mode and services are set |
| `GET /api/auth/nonce`, `POST /api/auth/verify`, `GET/DELETE /api/auth/session` | Session of the firm whose account wallet signs |
| `GET/POST /api/firms` | Firm directory (POST needs the session) |
| `GET/POST /api/pools/meta` | Pool product names (POST only by the pool's supplier, checked on chain) |
| `POST /api/clearing` | Finds and clears loops now. Takes no input and answers only with how many it cleared |
| `POST /api/gas` | Test BNB for a wallet that Netting made in the browser |
