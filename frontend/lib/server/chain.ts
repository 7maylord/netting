import "server-only";
import { createPublicClient, type Address } from "viem";
import { bscTestnet } from "viem/chains";
import { nettingAbi } from "../abi";
import { ADDR } from "../env";
import { steady } from "../reads";
import { serverEnv } from "./env";

const connect = () => createPublicClient({ chain: bscTestnet, transport: steady(serverEnv().rpc) });
let client: ReturnType<typeof connect> | undefined;
/** One for all, so that every read knows the newest block that any of them saw. */
export const serverClient = () => (client ??= connect());

/** The firm's own wallet, for that wallet or for the app wallet that holds its account. Null without an account. */
export async function firmOf(wallet: Address): Promise<Address | null> {
  const netting = { address: ADDR.netting!, abi: nettingAbi } as const;
  const id = await serverClient().readContract({ ...netting, functionName: "accountIdOf", args: [wallet] });
  return id ? (await serverClient().readContract({ ...netting, functionName: "accountOf", args: [id] })).owner : null;
}
