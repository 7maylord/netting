import type { Address } from "viem";

const addr = (v: string | undefined) => (v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined);

/** Contract addresses from contracts/deployments/97.json. Without all three the site runs in Demo mode. */
export const ADDR = {
  token: addr(process.env.NEXT_PUBLIC_PAY_TOKEN),
  netting: addr(process.env.NEXT_PUBLIC_NETTING),
  groupBuy: addr(process.env.NEXT_PUBLIC_GROUP_BUY),
};

export const LIVE = Boolean(ADDR.token && ADDR.netting && ADDR.groupBuy);

export const RPC = process.env.NEXT_PUBLIC_BSC_TESTNET_RPC || "https://bsc-testnet.bnbchain.org";

/** First block to scan for events in live mode (the deploy block). 0 = scan only recent blocks. */
export const DEPLOY_BLOCK = BigInt(process.env.NEXT_PUBLIC_DEPLOY_BLOCK || "0");

export const ZAMA_RELAYER = "https://relayer.testnet.zama.org";

export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "";

export const TOKEN_SYMBOL = process.env.NEXT_PUBLIC_TOKEN_SYMBOL || "cNGN";

export const EXPLORER = "https://testnet.bscscan.com";
