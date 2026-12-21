# Netting: implementation plan

Date: 2026-12-21. Deadline: 2027-01-15, 23:59 UTC (2027-01-16, 00:59 Lagos time). Read the [PRD](PRD.md) and the [TRD](TRD.md).

## 1. Goal

Ship Netting to BSC testnet with a live web app, docs, a 3-minute video and an X post. The core is private invoices and private clearing. The group buy ships only if the core passes the January 3 gate.

## 2. Start from Paynyx

| Keep from Paynyx | Change | Drop |
|---|---|---|
| Foundry setup, versions, remappings | Rename the token to `NettingToken` | `PaynyxPayroll.sol`, `AgentAllowanceVault.sol` and their tests |
| `Base.t.sol` helpers and the HCU test pattern | New base contract `NettingBase` | Supabase, keeper, cron route, payroll workflow |
| Deploy script and smoke script pattern | New contracts and ABIs | Payroll pages |
| `frontend/lib/chain.ts`, Privy, page shell | New routes | |

## 3. Phases

| Phase | Output | Done when |
|---|---|---|
| 0. Setup | Repo from Paynyx parts, CI with `forge test` | `forge test` runs on an empty `Netting.sol` |
| 1. Invoices | `Netting.sol` issue, accept, reject, close, pay; tests | Invoice, ACL and pay tests pass |
| 2. Clearing | `clear` with tree min, consent, cleared totals; fuzz, invariant, HCU tests | k = 16 under the HCU limits; net-position invariant holds |
| 3. Testnet | Deploy, verify, smoke script | A 3-firm loop clears on BSC testnet and each firm decrypts the right number |
| 4. Bot | `scripts/clearer.ts` and tests | The bot finds and clears loops on testnet by itself |
| 5. App | Ledger, invoice, clearing pages | The full core story runs from the browser |
| Gate (Jan 3) | Decision | Phase 3 to 5 pass from the browser on testnet |
| 6. Group buy | `GroupBuy.sol`, tests, pages | A pool closes, the tier is public, invoices appear |
| 7. Ship | Polish, docs, site, video, X post, submission | All four HackQuest links submitted |

## 4. Day-by-day timeline

| Date | Work |
|---|---|
| Tue Dec 22 | Zama office hours, 10:00 UTC (11:00 Lagos): ask about solo entries, two tracks, relayer limits and decryption time on BSC. Set up the repo from Paynyx parts. Get test BNB for five wallets. |
| Wed Dec 23 | `Netting.sol`: invoice struct, issue, accept, reject, close. ACL grants. Tests. |
| Thu Dec 24 | `pay` with the returned `moved` handle. Pay tests, ACL tests. |
| Fri Dec 25 | Buffer (holiday). |
| Sat Dec 26 | `clear`: loop checks, duplicate check, consent, tree min, sub, cleared totals. Clearing tests. |
| Sun Dec 27 | Fuzz and invariant tests. HCU tests for k = 3, 8, 16. Fix the limits if needed. |
| Mon Dec 28 | Deploy to BSC testnet. Verify on BscScan. Smoke script: a 3-firm loop. |
| Tue Dec 29 | Clearer bot: event reader, graph, Johnson's algorithm, greedy pick. Unit tests. |
| Wed Dec 30 | Bot on testnet. Optional GitHub Actions schedule. |
| Thu Dec 31 | App: chain and SDK wiring, ledger page, decrypt in one request. |
| Fri Jan 1 | App: issue, accept, pay, close pages. |
| Sat Jan 2 | App: clearing page, role switcher with five test wallets. |
| **Sun Jan 3** | **Gate.** Run the core story from the browser on testnet: three invoices, clear, decrypt, pay. Pass: start the group buy. Fail: fix the core and skip the group buy. |
| Mon Jan 4 | `GroupBuy.sol`: open, join, change, close with tier handle. Tests. |
| Tue Jan 5 | `finalize` with `checkSignatures`, replay guard, `invoiceBatch`. Tests and HCU. |
| Wed Jan 6 | Deploy `GroupBuy`, set issuer, testnet smoke for a pool. |
| Thu Jan 7 | Pool pages for members and the supplier, including the public-decryption step. |
| Fri Jan 8 | Full story on testnet: Ada's pool, then the Chidi, Ada, Musa loop, then payment. |
| Sat Jan 9 | Fix bugs found on Jan 8. Loading and error states for every FHE step. |
| Sun Jan 10 | README, privacy table, threat model, known limits, mainnet notes. |
| Mon Jan 11 | Deploy the site. Test on a fresh browser and on a phone. |
| Tue Jan 12 | Record the 3-minute video. |
| Wed Jan 13 | Write the X thread. You post it. |
| Thu Jan 14 | Submit on HackQuest: repo, site, X post, video. |
| Fri Jan 15 | Buffer. Final deadline 23:59 UTC. |

If the gate fails, use January 4 to 8 for core fixes, the bot schedule, the viewer share (INV-6) and polish.

## 5. Demo script (3 minutes)

| Time | Show | Say |
|---|---|---|
| 0:00 | Title | Small firms wait for cash that is stuck in loops of debt. |
| 0:15 | One number | Ten listed Nigerian consumer-goods firms had ₦515.3bn of receivables in Q1 2026. |
| 0:25 | Pool page | Five shop owners pool a rice order. Orders are encrypted. |
| 0:50 | Pool closes | Only "1,000-bag price reached" becomes public. |
| 1:00 | Ledger | Each shop owner now has an encrypted invoice to Ada. Ada owes Musa. Musa owes Chidi. |
| 1:15 | Clearing page | The bot finds the loop. One transaction clears it. |
| 1:30 | Ledgers of three firms | Each firm decrypts its own invoice: ₦2.5m less. ₦7.5m of debt is gone, and no money moved. |
| 1:50 | BscScan | The amounts on chain are ciphertext handles. |
| 2:05 | Pay | Chidi pays the ₦1.5m that is left. The amount stays hidden. |
| 2:20 | Privacy table | Who can decrypt what, and what stays public. |
| 2:40 | Roadmap | Hide who owes whom with MPC; real stablecoin on mainnet in 2027. |
| 2:55 | End | Netting. Trade together, keep your books private. |

## 6. Risks

| Risk | Effect | Action |
|---|---|---|
| BSC testnet is new (live since Dec 15) | SDK or relayer bugs, slow decryption | Deploy by Dec 28; ask at office hours; show loading states |
| HCU limits | `clear` or `invoiceBatch` reverts | Tree min; HCU tests; cut `MAX_CYCLE` to 8 if needed |
| Graph is public | Judges ask about privacy of trading partners | Say it in the docs and the video; name MPC as the next step |
| Two features in 25 days | Late or weak demo | Jan 3 gate; cut list below |
| Judges see a niche B2B tool | Lower use-case score | Lead with the ₦515.3bn number and a clear loop story |
| Silent zero transfer on pay | Invoice looks paid when it is not | Use the returned `moved` handle (TRD 3.4) |
| Solo or two-track rules | Disqualification risk | Ask on Dec 22 and keep the answer in writing |

## 7. Cut list (cut from the top when late)

1. The group buy (gate).
2. The bot schedule on GitHub Actions (run the bot by hand).
3. Cleared totals per firm (CLR-5).
4. Viewer share (INV-6).
5. Tree min (use a chain of `FHE.min` with `MAX_CYCLE = 8`).
6. Role switcher (use five browser profiles).
7. Graph drawing on the clearing page (show a list).

Never cut: encrypted invoices, `clear`, pay, the testnet deploy, the privacy table, the video.

## 8. Definition of done

- All P0 requirements in the PRD pass their tests.
- `forge test` passes in CI.
- The smoke script passes on BSC testnet.
- The live site runs the core story with five wallets.
- README states what stays encrypted, who can decrypt it and what stays public.
- HackQuest submission has the repo, site, X post and video links.
