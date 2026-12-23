import "server-only";
import { createPublicClient, http, type Address } from "viem";
import { bscTestnet } from "viem/chains";
import { nettingAbi } from "../abi";
import { INDEX_EVENTS, peerIndex } from "../peers";
import { ADDR } from "../env";
import type { Invoice, InvoiceStatus } from "../types";
import { serverEnv } from "./env";

export const serverClient = () => createPublicClient({ chain: bscTestnet, transport: http(serverEnv().rpc) });

// One index per server instance: later requests read only new blocks.
const peers = peerIndex((fromBlock, toBlock) =>
  serverClient().getLogs({ address: ADDR.netting!, events: INDEX_EVENTS, fromBlock, toBlock }),
);

/** Public invoice heads, clearing peers and cleared loops, read on the server (no amounts exist here). */
export async function readGraph() {
  const netting = ADDR.netting;
  if (!netting) throw new Error("NEXT_PUBLIC_NETTING is not set.");
  const pc = serverClient();
  const n = await pc.readContract({ address: netting, abi: nettingAbi, functionName: "invoiceCount" });
  const ids = Array.from({ length: Number(n) }, (_, i) => BigInt(i + 1));
  const heads = await pc.multicall({
    contracts: ids.map((id) => ({ address: netting, abi: nettingAbi, functionName: "invoiceOf", args: [id] }) as const),
    allowFailure: false,
  });
  const invoices: Invoice[] = heads.map((h, i) => {
    const [creditor, debtor, dueDate, status, poolId] = h as readonly [Address, Address, bigint, number, number];
    return { id: i + 1, creditor, debtor, dueDate: Number(dueDate), status: status as InvoiceStatus, poolId, viewers: [] };
  });
  const { trust, cycles, complete } = await peers(await pc.getBlockNumber());
  return { invoices, trust, cycles, peersComplete: complete };
}
