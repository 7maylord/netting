# Netting: technical requirements (TRD)

Status: draft. Date: 2026-12-21. Read the [PRD](PRD.md) first.

## 1. Stack

| Part | Choice | Notes |
|---|---|---|
| Chain | BNB Smart Chain testnet, chain ID 97 | Zama went live there on 2026-12-15. |
| FHE | Zama FHEVM v0.14 (testnet) | `@fhevm/solidity` 0.14.9, config `ZamaBscConfig`. |
| Contracts | Solidity 0.8.27, Foundry | `@fhevm/forge` 0.14.1 for tests (`TestFhevm`). Same setup as Paynyx. |
| Token standard | ERC-7984 | `@openzeppelin/confidential-contracts` 0.5.3. |
| Frontend | Next.js, viem, Privy | `@zama-fhe/sdk` 3.9.x, preset `bscTestnet`, no API key. |
| Bot and scripts | Node 22 + TypeScript, viem | Run by hand or by GitHub Actions. |
| Package manager | pnpm 10 | Same as Paynyx. |

Reuse from Paynyx: `foundry.toml`, `remappings.txt`, `package.json` versions, `MockConfidentialUSD.sol` (renamed), the `Base.t.sol` helpers (`canDecrypt`, `enc`, `balanceOf`), the HCU test pattern, the deploy script pattern, the testnet smoke script, `frontend/lib/chain.ts` (viem + SDK + Privy wallet), `providers.tsx` and the page shell. Drop the payroll contracts, the Supabase server and the payroll cron route.

## 2. Architecture

```
                 +--------------------+
 Members ------> |   GroupBuy.sol     |  encrypted orders, tier check, public tier
                 +---------+----------+
                           | issueFromPool (role)
                           v
 Firms --------> |   Netting.sol      |  encrypted invoices, accept, pay, close, clear
                 +---+-----------+----+
                     |           ^
     confidential    |           | clear(ids)  (anyone)
     transfers       v           |
                 +--------+   +--+--------------+
                 | ERC7984 |   | clearer bot     |  reads events, finds loops (off chain)
                 | token   |   | (frontend/)     |
                 +--------+   +-----------------+

 Browser: Next.js + Zama SDK encrypts inputs and decrypts handles the user may read.
 Zama relayer + KMS: input proofs, user decryption, public decryption of the pool tier.
```

## 3. Contracts

### 3.1 `NettingToken.sol` (test token)

- Copy of Paynyx `MockConfidentialUSD`: ERC-7984, 6 decimals, open faucet, `ZamaBscConfig`.
- Name and symbol set in the constructor, so the demo can use a naira-labeled test token. Production would use a real wrapped stablecoin (for example cUSDCMock on testnet: `0xbD875FBC6048461f703691793049Da082CeF9e78`).
- `Netting` and `GroupBuy` take any `IERC7984` at deploy time.

### 3.2 `Netting.sol` (core)

State:

```solidity
enum Status { None, Proposed, Active, Closed, Rejected }

struct Invoice {
    address creditor;
    address debtor;
    uint64  dueDate;      // public
    Status  status;       // public
    uint32  poolId;       // 0 if issued directly
    euint64 original;     // encrypted, never changes
    euint64 outstanding;  // encrypted, goes down on pay and clear
}

mapping(uint256 => Invoice) public invoices;
mapping(address => mapping(address => bool)) public trusts; // firm => peer => may share a loop
mapping(address => euint64) private clearedTotal;     // per firm
mapping(address => bool)    public isIssuer;          // GroupBuy contract
uint8 public constant MAX_CYCLE = 16;
```

Functions:

| Function | Caller | What it does |
|---|---|---|
| `issue(debtor, externalEuint64 amt, bytes proof, uint64 dueDate)` | creditor | `amount = FHE.fromExternal(amt, proof)`. Stores `original = outstanding = amount`. Status `Proposed`. Grants ACL (3.5). |
| `issueFromPool(creditor, debtor, euint64 amount, dueDate, poolId)` | `GroupBuy` only | Same, but status `Active` (the member agreed to the terms when it joined). |
| `accept(id)` / `reject(id)` | debtor | `Proposed` to `Active` or `Rejected`. |
| `close(id)` | creditor | `Active` to `Closed` (paid or forgiven). |
| `pay(id, externalEuint64 amt, bytes proof)` | debtor | See 3.4. |
| `setClearingPeers(address[], bool)` | any firm | Accept (or drop) firms that may share a clearing loop with the caller. |
| `clear(uint256[] ids)` | anyone | See 3.3. |
| `share(id, viewer)` | creditor or debtor | P1. `FHE.allow` on `original` and `outstanding` for `viewer`. |
| `outstandingOf(id)`, `originalOf(id)`, `clearedTotalOf(firm)` | view | Return handles. The SDK decrypts them for allowed users. |

Events: `InvoiceIssued(id, creditor, debtor, dueDate, poolId)`, `InvoiceAccepted(id)`, `InvoiceRejected(id)`, `InvoiceClosed(id)`, `InvoicePaid(id)`, `PeerSet(firm, peer, on)`, `CycleCleared(cycleId, ids)`. No event carries an amount.

### 3.3 Clearing

```solidity
function clear(uint256[] calldata ids) external {
    uint256 k = ids.length;
    require(k >= 2 && k <= MAX_CYCLE, BadLength());
    for (uint256 i; i < k; ++i) {
        Invoice storage a = invoices[ids[i]];
        Invoice storage b = invoices[ids[(i + 1) % k]];
        require(a.status == Status.Active, NotActive(ids[i]));
        require(a.creditor == b.debtor, NotACycle(i));      // A owes B, B owes C, ...
        // duplicate check: ids must be unique (sort-free check with a transient set)
    }
    // every firm in the loop (the creditors) must trust every other: k^2 reads, k <= 16
    require(trusts[firm_i][firm_j] for all i != j, NotTrusted(firm_i, firm_j));
    euint64 m = _minTree(ids);                               // pairwise min, depth ceil(log2 k)
    for (uint256 i; i < k; ++i) {
        Invoice storage a = invoices[ids[i]];
        a.outstanding = FHE.sub(a.outstanding, m);           // safe: m <= every outstanding
        _grantInvoice(a);
        _addCleared(a.creditor, m);                          // P1; each firm in the loop is
    }                                                        // creditor of exactly one edge
    emit CycleCleared(++cycleCount, ids);
}
```

Rules and notes:

- Edge direction: invoice i says `debtor` owes `creditor`. A loop needs `creditor(i) == debtor(i+1)` and `creditor(last) == debtor(first)`.
- `FHE.sub` cannot underflow here, because `m` is the minimum of the same values.
- Net position is unchanged: each firm in the loop loses `m` of receivable and `m` of payable. Tests prove this (CLR-4).
- If any invoice in the loop is already 0, `m` is 0 and nothing changes. The transaction wastes gas but is safe. The bot skips invoices whose parties closed them.
- A firm that appears twice in one loop (a figure-eight) is allowed; the loop check still holds. `_addCleared` then adds `m` twice, which is correct.
- Duplicate invoice ids in one call are rejected, so one invoice is not reduced twice.
- Leak: every firm in the loop learns `m`, because it sees its own invoice go down by `m`. Document this.

`_minTree`: reduce pairwise, `FHE.min(x[2j], x[2j+1])`, until one value is left. Sequential depth is `ceil(log2 k)` min operations instead of `k - 1`.

### 3.4 Payment

```solidity
function pay(uint256 id, externalEuint64 amt, bytes calldata proof) external {
    Invoice storage inv = invoices[id];
    require(msg.sender == inv.debtor && inv.status == Status.Active);
    euint64 want = FHE.min(FHE.fromExternal(amt, proof), inv.outstanding);
    FHE.allowTransient(want, address(token));                // v0.14: no implicit allowance
    euint64 moved = token.confidentialTransferFrom(inv.debtor, inv.creditor, want);
    inv.outstanding = FHE.sub(inv.outstanding, moved);       // use what really moved
    _grantInvoice(inv);
    emit InvoicePaid(id);
}
```

- The debtor first calls `token.setOperator(netting, until)`.
- ERC-7984 sends 0 if the balance is too low. Using the returned `moved` handle means the invoice goes down only by what was really paid.
- The payment amount is encrypted. The creditor and debtor decrypt the new outstanding balance.

### 3.5 ACL (who can decrypt)

`_grantInvoice(inv)` after every change of `original` or `outstanding`:

- `FHE.allowThis(handle)` so the contract can use it later.
- `FHE.allow(handle, inv.creditor)` and `FHE.allow(handle, inv.debtor)`.
- Re-grant every viewer from `share` (P1).

`clearedTotal[firm]`: `allowThis` and `allow(firm)` only.

No handle is ever allowed to the clearer, the supplier of another pool, or the public.

### 3.6 `GroupBuy.sol` (gate feature)

State:

```solidity
struct Tier { uint64 minQty; uint64 unitPrice; }             // public offer, ascending
struct Pool {
    address supplier;
    Tier[3] tiers; uint8 tierCount;
    uint64 deadline;
    uint64 creditDays;
    uint8  tierReached;    // 0 = not set or failed; 1..3 after finalize
    PoolState state;       // Open, Closing, Succeeded, Failed
    euint64 total;         // encrypted, nobody can decrypt
    euint8  tierHandle;    // made publicly decryptable at close
    address[] members;
    uint256 nextToInvoice; // for batched finalize
}
mapping(uint256 => mapping(address => euint64)) private orderOf;
```

Functions:

| Function | Caller | What it does |
|---|---|---|
| `openPool(tiers, deadline, creditDays)` | supplier | Checks tiers ascend. |
| `join(poolId, externalEuint64 qty, proof)` | member | Stores the order. `total = FHE.add(total, qty)`. ACL: member and this. |
| `changeOrder(poolId, externalEuint64 qty, proof)` | member | `total = FHE.add(FHE.sub(total, old), new)`. Before the deadline only. |
| `close(poolId)` | anyone, after the deadline | Computes `tierHandle` (below), calls `FHE.makePubliclyDecryptable(tierHandle)`, state `Closing`. |
| `finalize(poolId, uint8 tier, bytes proof)` | anyone | `FHE.checkSignatures([tierHandle], abi.encode(tier), proof)`. Sets `tierReached`. State `Succeeded` if tier > 0, else `Failed`. |
| `invoiceBatch(poolId, uint256 count)` | anyone | For the next `count` members: `amount = FHE.mul(order, unitPrice)` (scalar), `netting.issueFromPool(supplier, member, amount, deadline + creditDays, poolId)`, `FHE.allow(order, supplier)`. |

Tier computation, all on encrypted `total` with public thresholds:

```solidity
euint8 t = FHE.asEuint8(0);
for (uint8 i; i < p.tierCount; ++i) {
    t = FHE.select(FHE.ge(p.total, p.tiers[i].minQty), FHE.asEuint8(i + 1), t);
}
```

- Only the tier index becomes public, so the public learns a range for the total, not the total.
- Order size must fit `uint64` and `order * unitPrice` must fit `uint64`. Cap `unitPrice` and order size in `openPool` and `join` (for example order up to 10^6 units and price up to 10^12 base units).
- `finalize` must reject a second call (replay), because `checkSignatures` does not stop replay.
- Leak: the tier reached and the number of members are public.

### 3.7 Upgrades and admin

- No proxy. Redeploy for fixes during the hackathon.
- `Netting` owner can set `isIssuer[groupBuy]` once. No admin can read amounts or move funds.

## 4. FHE cost (HCU) budget

Defaults on testnet: 20,000,000 HCU per transaction, 5,000,000 HCU sequential depth. euint64 costs: add or sub 162k (non-scalar), min 219k, ge with a scalar about 119k, select 55k, scalar mul 365k.

| Call | Main operations | Estimate | Limit check |
|---|---|---|---|
| `issue` | fromExternal, grants | small | fine |
| `pay` | min, transfer (about 4 ops), sub | about 0.9M | fine |
| `clear`, k = 3 | 2 min, 3 sub, 3 add | about 1.4M total, depth about 0.8M | fine |
| `clear`, k = 16 | 15 min, 16 sub, 16 add | about 8.5M total, depth 4 min + sub + add = about 1.2M | fine |
| `join` | add | about 0.2M | fine |
| `close`, 3 tiers | 3 ge, 3 select | about 0.6M | fine |
| `invoiceBatch`, n members | n scalar mul + grants | about 0.4M each | n up to about 40; use 20 |

Every estimate must be measured with `resetHCU()` / `lastHCU()` in `test/HCU.t.sol`, as in Paynyx. Tests assert `transaction < 20M` and `maxHandle < 5M` for `clear` with k = 16 and `invoiceBatch` with n = 20.

## 5. Clearer bot (`frontend/scripts/clearer.ts`)

Why off chain: finding loops in a graph has no fixed cost, so it cannot run in a transaction. The contract only checks a loop, which is cheap and fixed. The graph is public, so anyone can run the bot, and the bot never needs an amount.

Steps:

1. Read every invoice head with `invoiceOf`, and the `PeerSet` and `CycleCleared` events from the deploy block. Stop if the events could not be read in full. Build the graph: node = firm, edge debtor to creditor = one active invoice (keep edge ids; parallel edges allowed).
2. Drop edges whose two firms do not accept each other. After step 3, drop loops where some firm has not accepted every other firm in the loop.
3. Find simple cycles up to length 16 with a depth-first search, bounded by length. Skip a cycle that was cleared before: one of its invoices is at 0 for good, so clearing it again moves nothing.
4. Pick cycles greedily: shortest first, each invoice used at most once per round. Amounts are unknown, so short loops are the best guess (fewer firms, less gas).
5. Send `clear(ids)` for each picked cycle. Wait for the receipt, then continue. A loop that fails does not stop the next one.

The bot keeps no checkpoint file: each run rebuilds its state from the chain.

Run modes: `pnpm clear:once` by hand; GitHub Actions on a schedule (copy the Paynyx workflow pattern, off unless a variable is set) (P1). The bot key holds only test BNB for gas.

## 6. Frontend

Routes (Next.js app router):

| Route | Purpose |
|---|---|
| `/` | Story and live state |
| `/ledger` | My receivables and payables; decrypt all in one request (up to 50 handles per user-decrypt request) |
| `/invoice/new` | Issue an invoice (amount encrypted in the browser) |
| `/invoice/[id]` | Accept, reject, pay, close, share |
| `/clearing` | Graph without amounts, found loops (same algorithm as the bot, in the browser), "Clear" button, history, my cleared total |
| `/pools`, `/pools/[id]` | Join, change order, see tier reached (gate) |
| `/supplier` | Open pool, close, finalize, invoice batches, see orders (gate) |

Client libraries:

- `lib/chain.ts`: reuse from Paynyx. viem public and wallet clients on chain 97, lazy Zama SDK (`bscTestnet` preset), Privy provider.
- `lib/fhe.ts`: `encrypt64(contract, user, value)`, `decryptMany(handles, contract)`, `publicDecrypt(handle)` for the pool tier.
- `lib/graph.ts`: shared cycle finder for the browser and the bot.
- Firm names: kept in the browser only (localStorage), never on chain.
- Demo: a "role switcher" with five test wallets for the video. Test keys only, testnet only, never in production builds.

No backend server. Supabase is not used.

## 7. Testing

Foundry (`contracts/test`):

| File | What it proves |
|---|---|
| `Netting.t.sol` | issue, accept, reject, close, pay; status rules; only parties can act |
| `NettingACL.t.sol` | creditor and debtor can decrypt; a third firm, the clearer and the supplier of another pool cannot (`canDecrypt`) |
| `Clearing.t.sol` | loops of 2, 3, 4, 8 and 16; not-a-loop reverts; inactive reverts; no-consent reverts; duplicate ids revert; zero edge is a no-op; figure-eight loop |
| `ClearingFuzz.t.sol` | random amounts: after `clear`, each outstanding equals old minus min, and at least one edge is 0 |
| `ClearingInvariant.t.sol` | random sequences of issue, pay and clear never change any firm's net position |
| `Pay.t.sol` | partial pay, overpay capped at outstanding, pay with low balance reduces by 0 |
| `GroupBuy.t.sol` | tiers, below minimum fails, change order, finalize replay rejected, batches, invoices created and Active, supplier ACL only after success |
| `HCU.t.sol` | budget in section 4 |

Scripts:

- `frontend/scripts/smoke-testnet.ts`: on BSC testnet, three wallets: three invoices in a loop, clearing peers, clear, decrypt and check the numbers, one payment.
- `frontend/lib/loops.test.mjs`, `frontend/scripts/clearer.test.mjs`: cycle finder on fixed graphs, event reader, one bot round.

## 8. Deployment

1. `forge script script/Deploy.s.sol --rpc-url bsc_testnet --account <keystore> --broadcast`: deploy `NettingToken`, `Netting`, `GroupBuy`; `netting.setIssuer(groupBuy)`. Write addresses to `contracts/deployments/97.json`.
2. Verify on BscScan.
3. Copy ABIs to `frontend/lib/abi.ts`.
4. `pnpm smoke` in `frontend`.
5. Deploy the frontend to Vercel with `NEXT_PUBLIC_*` addresses and the Privy app id.

## 9. Security notes

- `FHE.fromExternal` no longer grants a transient allowance in v0.14. Call `FHE.allowTransient` before passing a handle to the token.
- Never pass a handle the caller cannot use: check `FHE.isSenderAllowed` where a function takes an existing handle.
- `checkSignatures` does not stop replay. Store the result once.
- Reentrancy: the token callback path is not used (`confidentialTransferFrom`, not `...AndCall`). Use checks-effects-interactions anyway.
- The clearer can only call `clear`, which cannot create or move value. A bad loop reverts.
- Group buy: a member could join with 0 to see the tier. The tier is public anyway, so this leaks nothing new.
- Every firm in a cleared loop learns the loop minimum, which can be the amount of an invoice between two other firms. With a global consent flag any counterparty could pick such a loop (audit finding M-1). So `clear` requires every firm in the loop to trust every other one.

## 10. Repository layout (target)

```
netting/
  README.md
  docs/        PRD.md  TRD.md  IMPLEMENTATION_PLAN.md
  contracts/   foundry.toml  src/  test/  script/  deployments/
  frontend/    app/  components/  lib/  scripts/ (clearer.ts  smoke-testnet.ts)
  .github/workflows/clearer.yml
```
