import { http, numberToHex, type Abi, type Address, type Hex, type PublicClient, type Transport } from "viem";
import { nettingAbi } from "./abi";

/** What the chain holds. Every bytes32 amount is a ciphertext. */
export type ChainSide = { wallet: Address; clears: boolean; code: Hex; codeKey: Hex };
export type ChainInvoice = { id: number; creditor: ChainSide; debtor: ChainSide; dueDate: bigint; poolId: number; status: number; original: Hex; outstanding: Hex };
export type ChainAccount = { id: number; owner: Address; wallet: Address; key: Hex; balance: Hex };
export type ChainCycle = { id: number; blockNumber: bigint; taken: Hex; ids: readonly number[] };

/** One view call for each id from 1 to `count`. */
export function readEach<T>(client: PublicClient, address: Address, abi: Abi, functionName: string, count: bigint) {
  const contracts = Array.from({ length: Number(count) }, (_, i) => ({ address, abi, functionName, args: [BigInt(i + 1)] }));
  return client.multicall({ contracts, allowFailure: false }) as Promise<T[]>;
}

const withId = <T,>(x: T, i: number) => ({ ...x, id: i + 1 });

export async function readNetting(client: PublicClient, address: Address) {
  const count = (functionName: "invoiceCount" | "accountCount" | "cycleCount") => client.readContract({ address, abi: nettingAbi, functionName });
  const [i, a, c] = await Promise.all([count("invoiceCount"), count("accountCount"), count("cycleCount")]);
  const [invoices, accounts, cycles] = await Promise.all([
    readEach<Omit<ChainInvoice, "id">>(client, address, nettingAbi, "invoiceOf", i),
    readEach<Omit<ChainAccount, "id">>(client, address, nettingAbi, "accountOf", a),
    readEach<Omit<ChainCycle, "id">>(client, address, nettingAbi, "cycleOf", c),
  ]);
  return { invoices: invoices.map(withId) as ChainInvoice[], accounts: accounts.map(withId) as ChainAccount[], cycles: cycles.map(withId) as ChainCycle[] };
}

const ABOUT_STATE = ["eth_call", "eth_estimateGas", "eth_getBalance"];

/**
 * An RPC service has many nodes, and "latest" is the newest block of the one that happens to answer. For large
 * questions that is often a node some blocks behind the one that confirmed a transaction: a new invoice does not
 * exist yet, and a payment seems undone. So here every question names its block, the newest one that was seen.
 */
export const steady =
  (url: string): Transport =>
  (config) => {
    const node = http(url)(config);
    const ask = node.request as (args: { method: string; params?: unknown[] }, options?: unknown) => Promise<unknown>;
    let newest = 0;
    let looked = 0; // when
    let looking: Promise<void> | null = null;
    const saw = (block: unknown) => void (newest = Math.max(newest, Number(block)));
    const look = async () => {
      saw(await ask({ method: "eth_blockNumber" }));
      looked = Date.now();
    };
    const request: typeof ask = async ({ method, params = [] }, options) => {
      if (ABOUT_STATE.includes(method) && (params[1] ?? "latest") === "latest") {
        if (Date.now() - looked > 1000) await (looking ??= look().finally(() => (looking = null)));
        params = [params[0], numberToHex(newest), ...params.slice(2)];
      }
      for (let left = 20; ; left--) {
        try {
          const answer = await ask({ method, params }, options);
          if (method === "eth_blockNumber") saw(answer);
          if (method === "eth_getTransactionReceipt" && answer) saw((answer as { blockNumber: Hex }).blockNumber);
          return answer;
        } catch (e) {
          // This node does not have the block yet.
          if (!left || !/header not found|unknown block/i.test(String((e as { details?: string }).details))) throw e;
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    };
    return { ...node, request: request as typeof node.request };
  };
