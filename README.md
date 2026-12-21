# Netting

Trade together, and keep your books private from your trading partners.

Netting is a private trade network on BNB Smart Chain testnet, built with Zama FHE for the BNB Privacy Hackathon (Zama track).

- **Private group buy:** Firms pool encrypted orders to reach a supplier's wholesale price. Only the price tier reached becomes public.
- **Private clearing:** Netting finds loops of debt (A owes B, B owes C, C owes A) and subtracts the smallest amount from each invoice, under encryption. Debt goes away, and no money moves.
- **Confidential settlement:** Firms pay what is left in an ERC-7984 confidential token.

## Status

Smart contracts written and tested locally (`contracts/`). Not deployed to testnet yet. The web app (`frontend/`) runs in Demo mode until the contract addresses are set; see [frontend/README.md](frontend/README.md). The clearing bot is not written yet.

```sh
cd contracts && pnpm install && forge test
cd frontend && pnpm install && pnpm dev
```

## Documents

- [Product requirements (PRD)](docs/PRD.md)
- [Technical requirements (TRD)](docs/TRD.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)

## What stays encrypted

| Data | Who can decrypt |
|---|---|
| Invoice amount and balance | Creditor and debtor |
| Pool order size | The member; the supplier after the pool succeeds |
| Pool total | Nobody |
| Payment amount | Payer and payee |

Public: who owes whom, due dates, pool members and the tier reached. See the PRD, section 7.

## Stack

Solidity 0.8.27, Foundry, Zama FHEVM v0.14, OpenZeppelin Confidential Contracts (ERC-7984), Next.js, viem, Privy, Zama SDK.
