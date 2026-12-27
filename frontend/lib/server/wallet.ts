import "server-only";
import { createWalletClient, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { steady } from "../reads";
import { serverClient } from "./chain";
import { serverEnv } from "./env";

/** A private key from an env variable. */
export function keyFrom(env: string) {
  const raw = (process.env[env] ?? "").trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error(`Set ${env} to a private key (a testnet wallet, never a real one).`);
  return `0x${raw}` as Hex;
}

export const walletFrom = (key: Hex) => createWalletClient({ account: privateKeyToAccount(key), chain: bscTestnet, transport: steady(serverEnv().rpc) });
export type Wallet = ReturnType<typeof walletFrom>;

/** Runs jobs one after another. One that fails does not stop the next. */
export function queue() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>) => {
    const mine = last.then(job);
    last = mine.catch(() => {});
    return mine;
  };
}

const turn = queue();

/**
 * Sends one transaction at a time and waits for its receipt. Another server can send from the same
 * wallet at that moment and take the nonce: then it tries again.
 */
export async function inTurn(send: () => Promise<Hex>) {
  const hash = await turn(async () => {
    for (let left = 4; ; left--) {
      try {
        return await send();
      } catch (e) {
        if (!left || !/nonce|replacement transaction|already known/i.test(String(e))) throw e;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  });
  const receipt = await serverClient().waitForTransactionReceipt({ hash, pollingInterval: 500 });
  if (receipt.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
  return receipt;
}

/** Simulates first, so a call that would revert costs no gas. Then sends it and waits for the receipt. */
export async function send(w: Wallet, address: Address, abi: Abi, functionName: string, args: readonly unknown[]) {
  const { request } = await serverClient().simulateContract({ address, abi, functionName, args, account: w.account });
  return inTurn(() => w.writeContract(request as never));
}
