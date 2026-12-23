# Netting

**Private trade financing for small firms.** Buy stock together on supplier credit, cancel debts that go round in a circle, and pay what is left. Every amount stays encrypted, even while the contract works with it.

Netting runs on BNB Smart Chain testnet and uses fully homomorphic encryption (FHE) from [Zama](https://www.zama.org). It was built for the Zama track of the BNB Privacy Hackathon. It uses test money only.

## The problem

Small firms run on credit from each other. That causes three problems:

- **Cash gets stuck.** A shop cannot pay its supplier until its own customers pay. In the first quarter of 2026, ten Nigerian consumer goods companies were owed ₦515.3bn, up from ₦423.4bn a year before ([BusinessDay](https://businessday.ng/market-intelligence/article/weakening-spending-power-forces-fmcg-firms-to-sell-on-credit/)).
- **Small orders cost more.** One shop alone rarely reaches a supplier's wholesale price.
- **The usual fixes expose your books.** To buy together, or to cancel debts against each other, firms must show their numbers to an operator or to competitors.

Netting does both without anyone seeing the numbers.

## What you can do

### 1. Buy together on credit

A supplier opens a pool with up to three public price levels, a closing time and credit terms of up to 365 days. Shops join with encrypted order sizes. When the pool closes, the contract compares the encrypted total with each level and makes only the level reached public. Each order then becomes an encrypted invoice at that price, due when the credit ends.

Nobody can read the pool total, not even the supplier. The supplier can read each order only after the pool succeeds, because it has to deliver. If no level is reached, nobody owes anything.

### 2. Bill a firm privately

Any firm can bill another. The amount is encrypted in the browser before it is sent. The other firm accepts or rejects the invoice. Only those two firms can read the amount, unless one of them shares the invoice with someone, such as an accountant (up to four viewers for each invoice).

### 3. Clear debts that go in a circle

When Chidi owes Ada, Ada owes Musa and Musa owes Chidi, part of the debt cancels out. The contract finds the smallest amount in the loop and takes it off every invoice, all under encryption. No money moves, and no firm's net position changes.

A loop can have 2 to 16 invoices. It clears only if every firm in it has accepted every other firm for clearing. Anyone can start it, and a bot looks for loops every 30 minutes.

### 4. Pay what is left

The firm that owes pays in a confidential stablecoin (ERC-7984). The chain shows that a payment happened, not how much it was. The contract never takes more than is owed, and an invoice goes down only by what really moved.

## Example

| Invoice | Before | After clearing |
|---|---|---|
| Chidi owes Ada | $4,000,000 | $1,500,000 |
| Ada owes Musa | $3,000,000 | $500,000 |
| Musa owes Chidi | $2,500,000 | $0 |
| **Total** | **$9,500,000** | **$2,000,000** |

The smallest debt, $2.5m, comes off all three invoices. $7.5m of debt is gone, and no money moved.

## Where the financing comes from

The credit comes from the **supplier**: goods now, payment later, on terms fixed when the pool opens. Clearing then lowers how much cash firms need to settle those debts.

Netting does not lend money, buy invoices or connect outside lenders today. See [What comes next](#what-comes-next).

## Who can see what

| Data | Who can read it |
|---|---|
| Invoice amount and what is still owed | The two firms on the invoice, and viewers they add |
| Payment amount | The payer and the payee |
| Token balance | Its holder |
| Order size in a pool | The buyer. The supplier too, once the pool succeeds and the order is invoiced |
| Pool total | Nobody |
| A firm's total cleared amount | That firm |
| Price level a pool reached | Everyone |
| Who owes whom, due dates, invoice status, pool members, clearing partners | Everyone |
| Firm and product names (kept off chain) | Everyone |

**What this means in practice:**

- **Trading partners are public.** Anyone must be able to find loops without a trusted operator, so the list of who owes whom is open. The amounts are not.
- **Firms in a cleared loop learn one number:** how much came off, because each sees its own invoice go down by it. That is why a loop needs every firm's consent.
- **Reading an amount takes a wallet signature.** Zama's key network checks the contract's access list first. The amount is decrypted in your browser and is never sent to our server.

## How it works

```
 Browser (Next.js, Zama SDK)         encrypts what you type, decrypts what you may read
        |
        v
 GroupBuy.sol                        encrypted orders, public price level
        |  issues invoices
        v
 Netting.sol  <---- clearing bot     encrypted invoices, clearing, payment
        |
        v
 ERC-7984 token                      confidential payments
```

- **Contracts:** Solidity 0.8.27, Foundry, Zama FHEVM, OpenZeppelin Confidential Contracts. They have no upgrade path. The deployer can do one thing: connect the group buy contract, once.
- **App:** Next.js and viem. Sign in with email or a wallet through Privy.
- **Server:** keeps firm names, product names and a log of clearing transactions. It never holds an amount.
- **Bot:** reads the public list of debts, picks loops and calls `clear`. It cannot see an amount or move anyone's money. Anyone can run one.

### Contracts on BNB Smart Chain testnet (chain 97)

| Contract | Address |
|---|---|
| Netting | [`0x560889972eAEa4675EfB5d31c76612fc89647004`](https://testnet.bscscan.com/address/0x560889972eAEa4675EfB5d31c76612fc89647004) |
| GroupBuy | [`0x866E69266a017371F94406418F2F4fc49B4101F1`](https://testnet.bscscan.com/address/0x866E69266a017371F94406418F2F4fc49B4101F1) |
| Payment token (Zama's test cUSDC) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |

## Try it

You need Node 22.18 or later, pnpm and, for the contracts, Foundry.

```sh
cd frontend
pnpm install
pnpm dev        # http://localhost:3000
```

**Demo mode.** Without settings, the contract rules run in your browser with five sample firms. No wallet is needed.

**Live mode.** Copy `.env.example` to `.env.local` and fill it in:

| Setting | What it is |
|---|---|
| `NEXT_PUBLIC_NETTING`, `NEXT_PUBLIC_GROUP_BUY`, `NEXT_PUBLIC_PAY_TOKEN` | The addresses above. All three turn live mode on |
| `NEXT_PUBLIC_DEPLOY_BLOCK` | `149998426` |
| `NEXT_PUBLIC_TOKEN_SYMBOL` | `cUSDC` |
| `NEXT_PUBLIC_PRIVY_APP_ID` | From the Privy dashboard. Add your site's address to its allowed origins |
| `NEXT_PUBLIC_BSC_TESTNET_RPC` | A BSC testnet RPC that serves event logs |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` | Optional: shared names and the clearing log. Run the SQL in `frontend/supabase/migrations` first |

Your wallet needs a little test BNB for gas. The app gives you test cUSDC under **Your firm**.

**What to expect:** the first encryption takes 10 to 25 seconds, because your browser builds a proof that the encrypted number is valid.

### Run the bot

```sh
cd frontend
pnpm clear:once --dry-run   # list the loops; sends nothing
pnpm clear:once             # clear them; needs CLEARER_PRIVATE_KEY
```

Use a wallet that holds only test BNB. On GitHub, the `clearing bot` workflow does this every 30 minutes with the secrets `CLEARER_PRIVATE_KEY` and `BSC_TESTNET_RPC`.

### Run the tests

```sh
(cd contracts && pnpm install && forge test)
(cd frontend && pnpm test)
(cd frontend && pnpm smoke)   # real encryption on testnet; needs three funded test wallets
```

The contract tests cover who can decrypt what, that clearing never changes a net position, and that the largest loop fits in Zama's compute limits.

## Limits today

- Testnet and test money only. The contracts have not had an outside audit.
- Netting does not enforce debts, handle disputes, or charge interest or late fees.
- There is one currency. Naira amounts in the app are converted for display.
- It clears one loop at a time. It does not search for the best result across the whole network.
- The bot cannot see that an invoice is already at zero, so it can sometimes spend gas on a loop that clears nothing.

## What comes next

1. **Early payment.** Let a funder pay a supplier early against a private invoice, reading only the invoices it is shown.
2. **Hidden trading partners.** Find loops without making the list of who owes whom public.
3. **Mainnet,** with a real confidential stablecoin and an outside audit.
