# Netting

**Private trade financing for small firms.** Buy stock together on supplier credit, cancel debts that go round in a circle, and pay what is left. Amounts stay encrypted, even while the contract works with them, and nobody else can see who trades with whom.

Netting runs on BNB Smart Chain testnet and uses fully homomorphic encryption (FHE) from [Zama](https://www.zama.org). It was built for the Zama track of the BNB Privacy Hackathon. It uses test money only.

## The problem

Small firms run on credit from each other. That causes three problems:

- **Cash gets stuck.** A shop cannot pay its supplier until its own customers pay. In the first quarter of 2026, ten Nigerian consumer goods companies were owed ₦515.3bn, up from ₦423.4bn a year before ([BusinessDay](https://businessday.ng/market-intelligence/article/weakening-spending-power-forces-fmcg-firms-to-sell-on-credit/)).
- **Small orders cost more.** One shop alone rarely reaches a supplier's wholesale price.
- **The usual fixes expose your books.** To buy together, or to cancel debts against each other, firms must show their numbers to an operator or to competitors.

Netting does both without anyone seeing the numbers, or who is behind them.

## What you can do

### 1. Buy together on credit

A supplier opens a pool with up to three public price levels, a closing time and credit terms of up to 365 days. Shops join with encrypted order sizes. When the pool closes, the contract compares the encrypted total with each level and makes only the level reached public. Each order then becomes an encrypted invoice at that price, due when the credit ends.

Nobody can read the pool total, not even the supplier. The supplier sees who joins, and can read each order only after the pool succeeds, because it has to deliver. Everyone else sees only how many buyers there are. If no level is reached, nobody owes anything.

### 2. Bill a firm privately

Any firm can bill another. The amount is encrypted in the browser before it is sent. The other firm accepts or rejects the invoice. Only those two firms can read the amount, or even tell whose invoice it is. Everyone else sees two wallets, a due date and a status. Either firm can share the invoice with someone, such as an accountant (up to four viewers for each invoice).

### 3. Clear debts that go in a circle

When Chidi owes Ada, Ada owes Musa and Musa owes Chidi, part of the debt cancels out. The contract finds the smallest amount in the loop and takes it off every invoice, all under encryption. No money moves, and no firm's net position changes.

A loop can have 2 to 16 invoices. Each firm decides if loops may go through its invoices, and can change its mind at any time. A bot looks for loops as soon as an invoice is accepted. It sees code numbers instead of firms, and no amounts.

### 4. Pay what is left

Each firm has a private account that holds a confidential stablecoin (ERC-7984). A payment moves money from one account to another and lowers the invoice by what really moved. The chain shows that an invoice was paid, not by whom or how much. The contract never takes more than is owed.

## Example

One trade, in two parts.

### Buying together

Ada sells rice at $42 a bag from 50,000 bags, and at $40 from 150,000. Chidi needs 100,000 bags. Two more shops, Bola and Ngozi, join with 60,000 bags between them.

| Chidi's 100,000 bags | Price a bag | Chidi owes Ada |
|---|---|---|
| Alone | $42 | $4,200,000 |
| Together with Bola and Ngozi | $40 | $4,000,000 |

Chidi saves $200,000 and gets 30 days to pay. Bola and Ngozi pay $40 a bag too. No shop sees what the others ordered. Ada can read the orders once the pool succeeds, to deliver them. Everyone else learns only that three shops joined and that the $40 level was reached.

### Clearing the circle

Chidi's $4,000,000 is the first of three debts that go in a circle.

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
| Which two firms are on an invoice | Those two firms. Everyone else sees two wallets |
| Payment amount, and who paid | The two firms on the invoice |
| Account balance | The firm |
| Order size in a pool | The buyer. The supplier too, once the pool succeeds and the order is invoiced |
| Who buys in a pool | The supplier. Everyone else sees how many buyers there are |
| Pool total | Nobody |
| Amount that a loop took off | The firms in the loop |
| Which firms were in a loop | Each firm knows its own two partners in it |
| That an invoice exists, its due date and status, and which invoices were cleared together | Everyone |
| A pool's supplier, price levels and the level it reached | Everyone |
| Which firms have an account, and when money goes in or out (not how much) | Everyone |
| Firm and product names (kept off chain) | Everyone |

**What this means in practice:**

- **A loop tells its firms one number:** how much came off, which is all that was left on the smallest invoice. That is why each firm chooses if loops may go through its invoices.
- **In a loop of three, each firm can work out that the other two trade with each other.** In a longer loop it cannot.
- **Amounts are decrypted in your browser.** Zama's key network checks the contract's access list first. An amount is never sent to our server.

## How trading partners stay hidden

Encrypted amounts are only half of a private invoice. The other half is who owes whom, and on a normal contract that is two public addresses.

1. **A wallet for each partner.** You sign one message, and the app makes your keys from it. With your key and your partner's public key, you both work out the same two wallets, and use them only with each other. Nobody else can tell that they are yours. They are reused by default, and you can switch to new ones whenever you like. Group buys and shared invoices always use other wallets than your private invoices, because the supplier of a group buy is public.
2. **Netting pays the gas.** If you sent test BNB to those wallets yourself, everyone could follow it back to you. The site's server sends it instead.
3. **Secret numbers.** Each firm has a secret number, stored encrypted on each of its invoices. To clear a loop, the contract compares these numbers under encryption: is the firm that is owed here the firm that owes there? If the loop is real, the smallest amount comes off every invoice. If not, zero comes off, and the chain does not show which of the two it was.
4. **Sealed codes.** To find loops, the bot must know which invoices belong to the same firm. Each firm gives it a short code made from its secret number, sealed so that only the bot can open it. The bot learns that code 71 owes code 35, not who they are.
5. **Payments in a crowd.** Accounts are in groups of 16. A payment rewrites every balance in the payer's group and in the payee's, and changes only the two whose secret numbers match. Everyone sees up to 32 balances change, not which two moved.

**What can still give a firm away:**

- **Few firms and good timing.** A payment hides only among the firms in its groups. Someone who knows when you traded can guess which invoice is yours.
- **Reuse.** Two invoices with the same two wallets are between the same two firms, whoever they are. A cleared loop also ties its invoices together.
- **Our server.** It pays the gas, so it could work out which wallets belong together if it kept a record. It keeps none, but you have to take our word for it.
- **Zama's gateway.** It sees which wallet asks to read which value. Several wallets that ask at the same moment probably belong to one firm.
- **The bot.** It can tell which code belongs to the supplier of a pool, because suppliers are public.

## How it works

```
 Browser (Next.js, Zama SDK)       makes your wallets, encrypts what you type, decrypts what you may read
        |
        v
 GroupBuy.sol                      encrypted orders, public price level
        |  issues invoices
        v
 Netting.sol  <---- clearing bot   encrypted invoices, accounts, clearing and payments
        |
        v
 ERC-7984 token                    confidential money in and out of accounts
```

- **Contracts:** Solidity 0.8.27, Foundry, Zama FHEVM, OpenZeppelin Confidential Contracts. They have no upgrade path. The deployer can do two things: connect the group buy contract, once, and name the clearing bot.
- **App:** Next.js and viem. Sign in with email or a wallet through Privy.
- **Server:** keeps firm names and product names, sends test BNB for gas and runs the bot. It never holds an amount, a firm's key or a list of who trades with whom.
- **Bot:** opens the sealed codes, picks loops and calls `clear`. It cannot see an amount, move anyone's money or invent a loop, because the contract checks each one. GitHub also runs it a few times a day, for any loop that the site missed.

### Contracts on BNB Smart Chain testnet (chain 97)

| Contract | Address |
|---|---|
| Netting | [`0x70b4CDC8817b4789af51684ADD8325352e91eBcD`](https://testnet.bscscan.com/address/0x70b4CDC8817b4789af51684ADD8325352e91eBcD) |
| GroupBuy | [`0xBa943eC23631B05Fd227716eB74C4C9FcA5bb1FE`](https://testnet.bscscan.com/address/0xBa943eC23631B05Fd227716eB74C4C9FcA5bb1FE) |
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
| `NEXT_PUBLIC_TOKEN_SYMBOL` | `cUSDC` |
| `NEXT_PUBLIC_PRIVY_APP_ID` | From the Privy dashboard. Add your site's address to its allowed origins |
| `NEXT_PUBLIC_BSC_TESTNET_RPC` | A BSC testnet RPC that serves event logs |
| `CLEARER_PRIVATE_KEY` | The wallet that clears loops and pays for gas. It needs test BNB. The contract names its public key, so to find loops with your own, deploy your own contracts |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` | Optional: shared names. Run the SQL in `frontend/supabase/migrations` first |

You need no BNB of your own. Open your account under **Your firm**, which also gives you test cUSDC.

**What to expect:** encrypting an amount takes 8 to 15 seconds, because your browser builds a proof that the encrypted number is valid. Chrome and Edge on a computer are the fastest. Your wallet asks for two signatures, one for your keys and one to open the account. After that, the app signs by itself.

### Run the bot

The site looks for loops after each accepted invoice. To do the same from the command line:

```sh
cd frontend
pnpm clear:once --dry-run   # list the loops; sends nothing
pnpm clear:once             # clear them
```

Both need `CLEARER_PRIVATE_KEY`, to open the codes. On GitHub, the `clearing bot` workflow does this on a timer with the secrets `CLEARER_PRIVATE_KEY` and `BSC_TESTNET_RPC`.

### Run the tests

```sh
(cd contracts && pnpm install && forge test)
(cd frontend && pnpm test)
(cd frontend && pnpm smoke)   # real encryption on testnet; needs three test keys and the bot's key
```

The contract tests cover who can decrypt what, that a false loop takes nothing, that clearing never changes a net position, and that the largest loop and the largest payment fit in Zama's compute limits.

## Limits today

- Testnet and test money only. The contracts have not had an outside audit.
- Netting does not enforce debts, handle disputes, or charge interest or late fees.
- There is one currency. Naira amounts in the app are converted for display.
- It clears short loops first, one at a time. It does not search for the best result across the whole network.
- The bot cannot see that an invoice is already at zero, so it can sometimes spend gas on a loop that clears nothing.
- Your wallet must sign with one plain key. Smart accounts and passkeys do not work yet.
- One wallet pays everyone's gas, with a limit for each server. That is enough for test money, not for real money.

## What comes next

1. **Early payment.** Let a funder pay a supplier early against a private invoice, reading only the invoices it is shown.
2. **Less trust in our server.** Spread gas payments and loop finding over several operators, so that no single one could link a firm's wallets.
3. **Mainnet,** with a real confidential stablecoin and an outside audit.
