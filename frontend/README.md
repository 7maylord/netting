# Netting frontend

Next.js (App Router) site for Netting, with API routes. pnpm, Privy sign-in, Zama SDK in the browser, optional Supabase.

```sh
cd frontend
pnpm install
cp .env.example .env.local   # fill in what you have
pnpm dev                     # http://localhost:3000
```

Checks: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`. The tests and scripts need Node 22.18 or later.

## Clearing bot

```sh
pnpm clear:once --dry-run    # print the loops that can be cleared; sends nothing, needs no key
pnpm clear:once              # clear one round of loops
```

The bot reads the public graph (who owes whom, never an amount), picks loops shortest first with each invoice used once, and calls `clear` for each. Anyone can run it. It needs `CLEARER_PRIVATE_KEY` in `.env.local`: a wallet that holds only test BNB for gas. It never clears the same loop twice, and it sends nothing if it could not read the full clearing history. It exits with code 1 if a loop failed.

On GitHub it runs every 30 minutes ([clearing-bot.yml](../.github/workflows/clearing-bot.yml)), or at once from the Actions tab. It needs the repository secrets `CLEARER_PRIVATE_KEY` and `BSC_TESTNET_RPC`. The contract address and deploy block are in that file: change them after a redeploy.

Limit: the bot cannot see that an invoice is already at 0, so a different loop through that invoice can cost gas and move nothing.

## Smoke test on testnet

```sh
pnpm smoke                   # about 70 seconds
```

Three firms bill each other in a loop, clear it, decrypt what is left, and one of them pays. Every number is checked, and so is that the third firm cannot read an invoice it is not on. It needs `TEST_PK_A`, `TEST_PK_B` and `TEST_PK_C` in `.env.test.local`: testnet wallets with a little test BNB. It closes its invoices at the end.

## Modes

- **Demo** (no contract addresses set): the rules of `Netting.sol` and `GroupBuy.sol` run in the browser, with five firms from the PRD story. Switch firm at the top right. Amounts are kept apart and come out only for a firm the contract would allow. Data stays in `localStorage`; "Put the demo back to the start" resets it.
- **Live** (all three addresses set): BSC testnet. Amounts are encrypted and decrypted in the browser with `@zama-fhe/sdk`. Sign in with Privy.

## Environment

| Variable | Needed for | Where it comes from |
|---|---|---|
| `NEXT_PUBLIC_PRIVY_APP_ID` | Privy sign-in | dashboard.privy.io. Add your site URL to the app's allowed origins. |
| `NEXT_PUBLIC_PAY_TOKEN`, `NEXT_PUBLIC_NETTING`, `NEXT_PUBLIC_GROUP_BUY` | Live mode | `contracts/deployments/97.json` after `forge script script/Deploy.s.sol` |
| `NEXT_PUBLIC_DEPLOY_BLOCK` | Full clearing history | The deploy transaction's block |
| `NEXT_PUBLIC_BSC_TESTNET_RPC` | Optional | Any BSC testnet RPC |
| `CLEARER_PRIVATE_KEY` | Clearing bot only | A new wallet with test BNB for gas |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` | Shared firm names, pool names, clearing log | Supabase project settings; `openssl rand -base64 32` |

Supabase: run `supabase/migrations/20261222000000_netting.sql` in the SQL editor. The database holds no amounts.

## Pages

| Route | What it does |
|---|---|
| `/` | Story, draw-the-loop demo, who can read what |
| `/onboard` | Sign in, firm name, clearing peers, test tokens |
| `/ledger` | Receivables and payables, show every amount with one signature |
| `/invoice/new`, `/invoice/[id]` | Bill a firm; accept, reject, close, share, show amounts |
| `/market`, `/market/new`, `/market/[id]` | Group buys: open, join with a sealed order, change, cancel, close, reveal tier, issue invoices |
| `/concord` | Public debt graph, loops found in the browser, clear, history, cleared total |
| `/settle` | Balance, faucet, pay what is left |
| `/privacy` | What stays encrypted and who can decrypt it |

## API routes

| Route | Purpose |
|---|---|
| `GET /api/health` | Which mode and services are set |
| `GET /api/auth/nonce`, `POST /api/auth/verify`, `GET/DELETE /api/auth/session` | Wallet-signature session (no gas) |
| `GET/POST /api/firms` | Firm directory (POST needs the session) |
| `GET/POST /api/pools/meta` | Pool product names (POST only by the pool's supplier, checked on chain) |
| `GET/POST /api/clearing/runs` | Clearing log (POST checks the `CycleCleared` event in the receipt) |
| `GET /api/clearing/loops` | Loops that can be cleared now, from the public graph |
