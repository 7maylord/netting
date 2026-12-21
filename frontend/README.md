# Netting frontend

Next.js (App Router) site for Netting, with API routes. pnpm, Privy sign-in, Zama SDK in the browser, optional Supabase.

```sh
cd frontend
pnpm install
cp .env.example .env.local   # fill in what you have
pnpm dev                     # http://localhost:3000
```

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm build`.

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
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` | Shared firm names, pool names, clearing log | Supabase project settings; `openssl rand -base64 32` |

Supabase: run `supabase/migrations/20261222000000_netting.sql` in the SQL editor. The database holds no amounts.

## Pages

| Route | What it does |
|---|---|
| `/` | Story, draw-the-loop demo, who can read what |
| `/onboard` | Sign in, firm name, clearing consent, test tokens |
| `/ledger` | Receivables and payables, unseal all in one signature |
| `/invoice/new`, `/invoice/[id]` | Bill a firm; accept, reject, close, share, unseal |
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
