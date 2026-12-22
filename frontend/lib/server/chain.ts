import "server-only";
import { createPublicClient, http, type Address } from "viem";
import { bscTestnet } from "viem/chains";
import { nettingAbi } from "../abi";
import { firmPairs, trustFrom } from "../graph";
import { ADDR } from "../env";
import type { Invoice, InvoiceStatus } from "../types";
import { serverEnv } from "./env";

export const serverClient = () => createPublicClient({ chain: bscTestnet, transport: http(serverEnv().rpc) });

/** Public invoice heads and clearing peers, read on the server (no amounts exist here). */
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
  const firms = [...new Set(invoices.flatMap((i) => [i.creditor.toLowerCase(), i.debtor.toLowerCase()]))];
  const pairs = firmPairs(firms);
  const flags = await pc.multicall({
    contracts: pairs.map(([a, b]) => ({ address: netting, abi: nettingAbi, functionName: "trusts", args: [a as Address, b as Address] }) as const),
    allowFailure: false,
  });
  return { invoices, trust: trustFrom(pairs, flags) };
}
