# Netting: product requirements (PRD)

Status: draft for the BNB Privacy Hackathon, Zama track. Date: 2026-12-21. Deadline: 2027-01-15, 23:59 UTC.

## 1. One-line pitch

Trade together, and keep your books private from your trading partners.

Netting is a private trade network on BNB Smart Chain. Small firms pool orders to get a supplier's wholesale price. Each order becomes an encrypted invoice. Netting then finds loops of debt between firms and cancels them, with no money moved. Firms pay what is left in a confidential stablecoin. Fully homomorphic encryption (FHE) from Zama keeps every amount encrypted, also while the contract computes on it.

## 2. Problem

- Small firms sell to each other on credit and then wait for cash. Firm A waits for B, B waits for C, and C waits for A.
- In Q1 2026, ten listed Nigerian consumer-goods firms had ₦515.3bn of trade receivables, 21.7% more than one year before (BusinessDay).
- Clearing debt loops is a known fix. Slovenia's business registry (AJPES) runs a monthly set-off: in 2025, about 2.41 billion of obligations were submitted and about 57.9 million were cleared, with about 1,000 debtors each month. In Italian invoice data, about 10% of debt sits in loops (Cycles Protocol paper).
- Firms do not want to show their invoices to competitors or partners. Today, clearing needs a trusted operator (a registry, a clearing house or a TEE) that sees all amounts.
- Small firms also miss wholesale prices, because each one alone is below the supplier's minimum order. If they pool orders, each one shows its volume to the others, who are often competitors.

## 3. Solution

1. **Private group buy:** Members enter encrypted order sizes in a supplier's pool. The contract checks the encrypted total against the supplier's price tiers and shows only the tier reached. Each member's order becomes an encrypted invoice to the supplier, on credit.
2. **Private clearing:** A bot finds loops of debt in the public list of who owes whom. The contract takes the smallest encrypted amount in the loop and subtracts it from each invoice in the loop. No firm sees the other firms' amounts.
3. **Confidential settlement:** A debtor pays what is left in an ERC-7984 confidential token. The payment amount stays encrypted.

## 4. Users

| User | Goal | What they see |
|---|---|---|
| Firm (debtor and creditor) | Get paid faster and owe less, without showing its books | Its own invoices, its own cleared total |
| Supplier | Sell at wholesale volume, get paid | Each order in its pool after close; its own invoices |
| Pool member | Get the wholesale price without showing volume | Its own order; the tier reached |
| Clearer (bot operator, anyone) | Run the clearing | Who owes whom; never amounts |
| Viewer (accountant or auditor, optional) | Check one firm's invoices | Only invoices the firm shares |

## 5. User stories

### Story A: the group buy

Ada imports rice. Her price drops above 1,000 bags and again above 2,000. Chidi and four other shop owners need rice.

1. Ada opens a pool: three price tiers, a 3-day window and 30-day credit.
2. Each shop owner enters an encrypted order. Chidi orders 400 bags. Nobody sees his number.
3. When the window ends, the contract shows "1,000-bag price reached". It does not show the total.
4. Each shop owner gets an encrypted invoice to Ada at the 1,000-bag unit price. Ada sees each order and invoice, because she must deliver. Chidi owes Ada ₦4m.

### Story B: the clearing

1. Ada owes Musa's trucking firm ₦3m for the delivery. Musa's firm owes Chidi ₦2.5m for food for its drivers. Both invoices are in Netting.
2. That night, the bot finds the loop Chidi → Ada → Musa → Chidi.
3. The contract removes ₦2.5m from each invoice. Musa's firm owes Chidi nothing, Chidi owes Ada ₦1.5m, and Ada owes Musa ₦0.5m.
4. ₦7.5m of debt is gone, and no money moved. Each firm sees only its own invoices change.

### Story C: settlement

On day 30, Chidi pays Ada ₦1.5m in the confidential stablecoin. Ada's app shows the invoice as fully paid. The chain shows a payment, but not its amount.

## 6. Requirements

P0 = must ship by January 15. P1 = ship if time allows. P2 = after the hackathon.

### Invoices

| ID | Requirement | Priority |
|---|---|---|
| INV-1 | A creditor issues an invoice to a debtor with an encrypted amount and a due date. | P0 |
| INV-2 | The debtor accepts or rejects it. Only accepted invoices can be cleared or paid. | P0 |
| INV-3 | Only the creditor and the debtor can decrypt the amount and the outstanding balance. | P0 |
| INV-4 | The debtor pays part or all of the outstanding balance in the confidential token. A payment can never reduce the balance by more than what moved. | P0 |
| INV-5 | The creditor can close an invoice (paid or forgiven). | P0 |
| INV-6 | A party can share one invoice with a viewer (accountant or auditor). | P1 |

### Clearing

| ID | Requirement | Priority |
|---|---|---|
| CLR-1 | Anyone can submit a loop of 2 to 16 accepted invoices. The contract checks that it is a real loop. | P0 |
| CLR-2 | The contract subtracts the smallest amount in the loop from each invoice in it, under FHE. | P0 |
| CLR-3 | A loop is cleared only if every firm in it has accepted every other firm in it as a clearing peer. Every firm in a loop learns the loop minimum, so each firm chooses who may learn it. | P0 |
| CLR-4 | Clearing never changes any firm's net position (what it is owed minus what it owes). | P0 |
| CLR-5 | Each firm can decrypt its own total cleared amount. | P1 |
| CLR-6 | An off-chain bot finds loops and submits them. Anyone can run it. | P0 |
| CLR-7 | The bot runs on a schedule (GitHub Actions). | P1 |

### Group buy

| ID | Requirement | Priority |
|---|---|---|
| GB-1 | A supplier opens a pool with 1 to 3 price tiers (public), a deadline and credit terms. A higher tier needs more units and costs less per unit. | P1 (gate) |
| GB-2 | A member enters, changes or cancels an encrypted order before the deadline. | P1 (gate) |
| GB-3 | At close, only the tier reached becomes public. The total stays encrypted. | P1 (gate) |
| GB-4 | If a tier is reached, each member gets an accepted invoice to the supplier for order times tier price. | P1 (gate) |
| GB-5 | The supplier can decrypt each order only after the pool succeeds. | P1 (gate) |

The group buy ships only if the Netting core passes end to end on BSC testnet by January 3 (see the implementation plan).

### App

| ID | Requirement | Priority |
|---|---|---|
| APP-1 | Sign in with Privy or a browser wallet on BSC testnet. | P0 |
| APP-2 | Ledger view: my receivables and payables, decrypted in the browser. | P0 |
| APP-3 | Issue, accept, reject, close and pay invoices. | P0 |
| APP-4 | Clearing view: the public graph without amounts, found loops, a "clear" button and history. | P0 |
| APP-5 | Pool views for members and suppliers. | P1 (gate) |
| APP-6 | Clear loading states for encrypt, decrypt and public-decryption steps. | P0 |

## 7. Privacy guarantees

| Data | Encrypted | Who can decrypt |
|---|---|---|
| Invoice amount and outstanding balance | Yes | Creditor, debtor, and a viewer that a party adds |
| Amount cleared in a loop | Yes | Each firm in the loop can work it out from its own invoice |
| A firm's total cleared amount | Yes | That firm |
| Pool order size | Yes | The member; the supplier after the pool succeeds |
| Pool total | Yes | Nobody |
| Tier reached | No, made public at close | Everyone |
| Payment amount | Yes (ERC-7984) | Payer and payee |
| Who owes whom, due dates, pool members, clearing peers | No | Everyone |

What stays public, and why: the list of who owes whom must be public so that anyone can find loops without a trusted operator. This shows trading partners. Hiding it needs MPC or a TEE (see the Ethereum Foundation MPC paper and the Cycles Protocol), which is out of scope here.

## 8. Non-goals

- Full multilateral set-off with min-cost flow. Netting clears one loop at a time.
- Hiding who owes whom.
- Legal enforcement of invoices, disputes, interest or late fees.
- Fiat on and off ramps, KYC, more than one currency.
- Mainnet deployment.

## 9. Success measures for the hackathon

- The full story (group buy, clearing, settlement) runs on BSC testnet from the web app.
- A judge can see on BscScan that amounts are ciphertext handles.
- The docs explain what stays encrypted and who can decrypt it.
- All required items are submitted: repo, live site, 3-minute video, X post.

## 10. Prior art

| Project | What it does | Difference |
|---|---|---|
| Cycles Protocol (Informal Systems) | Clears debt loops with TEEs | The 2025 paper leaves an FHE version as future work. Netting is that FHE version, on chain. |
| Ethereum Foundation, ePrint 2024/2037 | Set-off in MPC | Research paper, no code. |
| Set-Off (ETHGlobal Singapore) | P2P loans with clearing, Phala TEE | TEE, lending focus. |
| SettleX | Nets cross-chain token flows | Not invoices, no FHE. |
| Covalent (Zama Season 2) | Hidden donations, public total | No tiers, no invoices. |
| CipherOps (Zama forum) | Confidential business tasks | Private invoicing only on its roadmap. |

## 11. Open questions

- Can a solo builder enter, and can one project enter two tracks? Ask at Zama office hours, December 22, 10:00 UTC.
- Which token for the demo: a mock naira token for the story, or a mock USD token (cUSDCMock on BSC testnet) for mainnet readiness? The plan uses a configurable token.
