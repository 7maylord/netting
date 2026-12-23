import { createWalletClient, http, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { serverClient } from "../lib/server/chain";
import { serverEnv } from "../lib/server/env";

/** A BSC testnet wallet from a private key in an env variable. */
export function walletFrom(env: string) {
  const raw = (process.env[env] ?? "").trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error(`Set ${env} to a private key (a testnet wallet, never a real one).`);
  return createWalletClient({ account: privateKeyToAccount(`0x${raw}` as Hex), chain: bscTestnet, transport: http(serverEnv().rpc) });
}
export type Wallet = ReturnType<typeof walletFrom>;

/** Simulates first, so a call that would revert costs no gas. Then sends it and waits for the receipt. */
export async function send(w: Wallet, address: Address, abi: Abi, functionName: string, args: readonly unknown[]) {
  const pc = serverClient();
  const { request } = await pc.simulateContract({ address, abi, functionName, args, account: w.account });
  const hash = await w.writeContract(request as never);
  const receipt = await pc.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
  return receipt;
}
