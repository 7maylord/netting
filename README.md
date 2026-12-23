# Netting

Trade together, and keep your books private from your trading partners.

Netting is a private trade network on BNB Smart Chain testnet, built with Zama FHE for the BNB Privacy Hackathon (Zama track).

- **Private group buy:** Firms pool encrypted orders to reach a supplier's wholesale price. Only the price tier reached becomes public.
- **Private clearing:** Netting finds loops of debt (A owes B, B owes C, C owes A) and subtracts the smallest amount from each invoice, under encryption. Debt goes away, and no money moves.
- **Confidential settlement:** Firms pay what is left in an ERC-7984 confidential token.

## Status

The contracts are live on BSC testnet (chain 97):

| Contract | Address |
|---|---|
| Netting | [`0x560889972eAEa4675EfB5d31c76612fc89647004`](https://testnet.bscscan.com/address/0x560889972eAEa4675EfB5d31c76612fc89647004) |
| GroupBuy | [`0x866E69266a017371F94406418F2F4fc49B4101F1`](https://testnet.bscscan.com/address/0x866E69266a017371F94406418F2F4fc49B4101F1) |
| Payment token (Zama's cUSDCMock) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |

The web app and the clearing bot (`frontend/`) work against them. A smoke test runs a three-firm loop on testnet with real encryption: bill, accept, clear, decrypt, pay. Without contract addresses, the web app runs in Demo mode, in the browser only. See [frontend/README.md](frontend/README.md) for setup, the bot and the smoke test.

```sh
(cd contracts && pnpm install && forge test)
(cd frontend && pnpm install && pnpm test && pnpm dev)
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
