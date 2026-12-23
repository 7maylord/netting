"use client";

/**
 * Live mode: Netting.sol, GroupBuy.sol and the ERC-7984 token on BSC testnet.
 * Reads are plain view calls (multicall). Amounts are handles; the Zama SDK decrypts
 * only the handles the contract ACL allows for the signed-in wallet.
 */
import { maxUint256, parseEventLogs, type Address, type Hex } from "viem";
import { groupBuyAbi, mintableErc20Abi, nettingAbi, tokenAbi, wrapperAbi } from "../abi";
import { decryptMany, encrypt64, publicClient, publicDecrypt, read, write } from "../chain";
import { ADDR } from "../env";
import { trustFrom } from "../graph";
import { INDEX_EVENTS, peerIndex } from "../peers";
import type { Amounts, Invoice, InvoiceStatus, MemberState, Pool, PoolState, Snapshot, Tier } from "../types";
import type { ClearResult, Engine, Step } from "./types";

const lc = (a: string) => a.toLowerCase();
const UNTIL = 2n ** 48n - 1n;

function need() {
  if (!ADDR.netting || !ADDR.groupBuy || !ADDR.token) throw new Error("Contract addresses are not set.");
  return { netting: ADDR.netting, groupBuy: ADDR.groupBuy, token: ADDR.token };
}

export class LiveEngine implements Engine {
  // Clearing peers and cleared loops from events; after the first snapshot, only new blocks are read.
  private peers = peerIndex((fromBlock, toBlock) =>
    publicClient.getLogs({ address: need().netting, events: INDEX_EVENTS, fromBlock, toBlock }),
  );

  kind = "live" as const;

  async snapshot(me?: Address | null): Promise<Snapshot> {
    const { netting, groupBuy, token } = need();
    const [invoiceCount, poolCount, block, cleared, balance] = await Promise.all([
      read<bigint>(netting, nettingAbi, "invoiceCount"),
      read<bigint>(groupBuy, groupBuyAbi, "poolCount"),
      publicClient.getBlock(),
      me ? read<Hex>(netting, nettingAbi, "clearedTotalOf", [me]) : null,
      me ? read<Hex>(token, tokenAbi, "confidentialBalanceOf", [me]) : null,
    ]);

    const ids = Array.from({ length: Number(invoiceCount) }, (_, i) => BigInt(i + 1));
    const [heads, viewers, handles] = await Promise.all([
      publicClient.multicall({
        contracts: ids.map((id) => ({ address: netting, abi: nettingAbi, functionName: "invoiceOf", args: [id] }) as const),
        allowFailure: false,
      }),
      publicClient.multicall({
        contracts: ids.map((id) => ({ address: netting, abi: nettingAbi, functionName: "viewersOf", args: [id] }) as const),
        allowFailure: false,
      }),
      publicClient.multicall({
        contracts: ids.map((id) => ({ address: netting, abi: nettingAbi, functionName: "outstandingOf", args: [id] }) as const),
        allowFailure: false,
      }),
    ]);
    const invoices: Invoice[] = heads.map((h, n) => {
      const [creditor, debtor, dueDate, status, poolId] = h as readonly [Address, Address, bigint, number, number];
      return {
        id: n + 1,
        creditor,
        debtor,
        dueDate: Number(dueDate),
        status: status as InvoiceStatus,
        poolId,
        viewers: [...(viewers[n] as readonly Address[])],
        handle: handles[n] as Hex,
      };
    });

    const pids = Array.from({ length: Number(poolCount) }, (_, i) => BigInt(i + 1));
    const [pheads, members] = await Promise.all([
      publicClient.multicall({
        contracts: pids.map((id) => ({ address: groupBuy, abi: groupBuyAbi, functionName: "poolOf", args: [id] }) as const),
        allowFailure: false,
      }),
      publicClient.multicall({
        contracts: pids.map((id) => ({ address: groupBuy, abi: groupBuyAbi, functionName: "membersOf", args: [id] }) as const),
        allowFailure: false,
      }),
    ]);
    const pools: Pool[] = [];
    for (let n = 0; n < pids.length; n++) {
      const [supplier, deadline, creditDays, tierCount, tierReached, state, activeMembers, nextToInvoice] = pheads[n] as readonly [
        Address, bigint, bigint, number, number, number, number, bigint,
      ];
      const list = [...(members[n] as readonly Address[])];
      const [tiers, states, invs] = await Promise.all([
        publicClient.multicall({
          contracts: Array.from({ length: tierCount }, (_, i) => ({ address: groupBuy, abi: groupBuyAbi, functionName: "tierOf", args: [pids[n], i] }) as const),
          allowFailure: false,
        }),
        publicClient.multicall({
          contracts: list.map((m) => ({ address: groupBuy, abi: groupBuyAbi, functionName: "memberState", args: [pids[n], m] }) as const),
          allowFailure: false,
        }),
        publicClient.multicall({
          contracts: list.map((m) => ({ address: groupBuy, abi: groupBuyAbi, functionName: "invoiceOf", args: [pids[n], m] }) as const),
          allowFailure: false,
        }),
      ]);
      pools.push({
        id: n + 1,
        supplier,
        deadline: Number(deadline),
        creditDays: Number(creditDays),
        tierReached,
        state: state as PoolState,
        activeMembers,
        nextToInvoice: Number(nextToInvoice),
        tiers: (tiers as readonly { minQty: bigint; unitPrice: bigint }[]).map((t) => ({ minQty: t.minQty, unitPrice: t.unitPrice })),
        members: list,
        memberState: Object.fromEntries(list.map((m, i) => [lc(m), states[i] as MemberState])),
        invoiceOf: Object.fromEntries(list.map((m, i) => [lc(m), Number(invs[i] as bigint)]).filter(([, v]) => v)),
      });
    }

    const { trust, cycles, complete } = await this.peers(block.number);
    // The caller's own row, read directly: exact even if the event index is short of history, so
    // turning clearing off revokes all of it. Every firm on any invoice or pool is checked; a peer
    // on no invoice cannot be in a loop, so it does not matter.
    if (me) {
      const known = [...new Set(invoices.flatMap((i) => [lc(i.creditor), lc(i.debtor)]).concat(pools.flatMap((p) => [lc(p.supplier), ...p.members.map(lc)])))];
      const mine = known.filter((f) => f !== lc(me)).map((f) => [lc(me), f] as const);
      const flags = await publicClient.multicall({
        contracts: mine.map(([a, b]) => ({ address: netting, abi: nettingAbi, functionName: "trusts", args: [a as Address, b as Address] }) as const),
        allowFailure: false,
      });
      trust[lc(me)] = trustFrom(mine, flags)[lc(me)] ?? [];
    }

    return { invoices, pools, trust, peersStale: !complete, cycles, now: Number(block.timestamp), mine: cleared && balance ? { cleared, balance } : undefined };
  }

  // ---------------------------------------------------------------- decryption

  async revealInvoices(me: Address, ids: number[], step?: Step) {
    const { netting } = need();
    const handles = await publicClient.multicall({
      contracts: ids.flatMap((id) => [
        { address: netting, abi: nettingAbi, functionName: "originalOf", args: [BigInt(id)] } as const,
        { address: netting, abi: nettingAbi, functionName: "outstandingOf", args: [BigInt(id)] } as const,
      ]),
      allowFailure: false,
    });
    step?.("Sign once to decrypt in your browser");
    const clear = await decryptMany(me, (handles as Hex[]).map((h) => ({ handle: h, contract: netting })));
    const out: Record<number, Amounts> = {};
    ids.forEach((id, n) => {
      out[id] = { original: clear[handles[2 * n] as Hex], outstanding: clear[handles[2 * n + 1] as Hex], handle: handles[2 * n + 1] as Hex };
    });
    return out;
  }

  async revealCleared(me: Address, step?: Step) {
    const { netting } = need();
    const h = await read<Hex>(netting, nettingAbi, "clearedTotalOf", [me]);
    step?.("Sign once to decrypt in your browser");
    return { value: (await decryptMany(me, [{ handle: h, contract: netting }]))[h], handle: h };
  }

  async revealBalance(me: Address, step?: Step) {
    const { token } = need();
    const h = await read<Hex>(token, tokenAbi, "confidentialBalanceOf", [me]);
    step?.("Sign once to decrypt in your browser");
    return { value: (await decryptMany(me, [{ handle: h, contract: token }]))[h], handle: h };
  }

  async revealOrder(me: Address, poolId: number, member: Address, step?: Step) {
    const { groupBuy } = need();
    const h = await read<Hex>(groupBuy, groupBuyAbi, "orderOf", [BigInt(poolId), member]);
    step?.("Sign once to decrypt in your browser");
    return (await decryptMany(me, [{ handle: h, contract: groupBuy }]))[h];
  }

  // ---------------------------------------------------------------- writes

  private async send(me: Address, address: Address, abi: Parameters<typeof write>[2], fn: string, args: readonly unknown[], step?: Step) {
    step?.("Confirm in your wallet");
    const receipt = await write(me, address, abi, fn, args);
    step?.("Confirmed on BSC testnet");
    return receipt;
  }

  async setPeers(me: Address, peers: string[], on: boolean, step?: Step) {
    await this.send(me, need().netting, nettingAbi, "setClearingPeers", [peers as Address[], on], step);
  }

  /**
   * Test tokens. NettingToken: one call to its open faucet. Zama's cUSDCMock (a wrapper, rate 1,
   * 6 decimals): mint its open ERC-20 (at most 1,000,000 a call), approve the wrapper once, wrap.
   */
  async faucet(me: Address, amount: bigint, step?: Step) {
    const token = need().token;
    const underlying = await read<Address>(token, wrapperAbi, "underlying").catch(() => null);
    if (!underlying) return void (await this.send(me, token, tokenAbi, "faucet", [me, amount], step));
    step?.("Step 1 of 3: mint test USDC");
    await this.send(me, underlying, mintableErc20Abi, "mint", [me, amount], step);
    if ((await read<bigint>(underlying, mintableErc20Abi, "allowance", [me, token])) < amount) {
      step?.("Step 2 of 3: let the wrapper take it (once)");
      await this.send(me, underlying, mintableErc20Abi, "approve", [token, maxUint256], step);
    }
    step?.("Step 3 of 3: wrap into confidential tokens");
    await this.send(me, token, wrapperAbi, "wrap", [me, amount], step);
  }

  async issue(me: Address, debtor: Address, amount: bigint, dueDate: number, step?: Step) {
    const { netting } = need();
    step?.("Encrypting in your browser");
    const { handle, proof } = await encrypt64(me, netting, amount);
    const r = await this.send(me, netting, nettingAbi, "issue", [debtor, handle, proof, BigInt(dueDate)], step);
    const ev = parseEventLogs({ abi: nettingAbi, logs: r.logs, eventName: "InvoiceIssued" })[0];
    return ev ? { id: Number(ev.args.id), handle } : undefined;
  }

  async accept(me: Address, id: number, step?: Step) {
    await this.send(me, need().netting, nettingAbi, "accept", [BigInt(id)], step);
  }

  async reject(me: Address, id: number, step?: Step) {
    await this.send(me, need().netting, nettingAbi, "reject", [BigInt(id)], step);
  }

  async close(me: Address, id: number, step?: Step) {
    await this.send(me, need().netting, nettingAbi, "close", [BigInt(id)], step);
  }

  async share(me: Address, id: number, viewer: Address, step?: Step) {
    await this.send(me, need().netting, nettingAbi, "share", [BigInt(id), viewer], step);
  }

  async pay(me: Address, id: number, amount: bigint, step?: Step) {
    const { netting, token } = need();
    const isOp = await read<boolean>(token, tokenAbi, "isOperator", [me, netting]);
    if (!isOp) {
      step?.("Let Netting move your tokens (operator)");
      await this.send(me, token, tokenAbi, "setOperator", [netting, UNTIL], step);
    }
    step?.("Encrypting in your browser");
    const { handle, proof } = await encrypt64(me, netting, amount);
    await this.send(me, netting, nettingAbi, "pay", [BigInt(id), handle, proof], step);
  }

  async clear(me: Address, ids: number[], step?: Step): Promise<ClearResult> {
    const r = await this.send(me, need().netting, nettingAbi, "clear", [ids.map(BigInt)], step);
    const ev = parseEventLogs({ abi: nettingAbi, logs: r.logs, eventName: "CycleCleared" })[0];
    return { cycleId: ev ? Number(ev.args.cycleId) : 0, txHash: r.transactionHash };
  }

  async openPool(me: Address, tiers: Tier[], deadline: number, creditDays: number, step?: Step) {
    const r = await this.send(me, need().groupBuy, groupBuyAbi, "openPool", [tiers, BigInt(deadline), BigInt(creditDays)], step);
    const ev = parseEventLogs({ abi: groupBuyAbi, logs: r.logs, eventName: "PoolOpened" })[0];
    return ev ? Number(ev.args.poolId) : undefined;
  }

  async join(me: Address, poolId: number, qty: bigint, step?: Step) {
    const { groupBuy } = need();
    step?.("Encrypting in your browser");
    const { handle, proof } = await encrypt64(me, groupBuy, qty);
    await this.send(me, groupBuy, groupBuyAbi, "join", [BigInt(poolId), handle, proof], step);
  }

  async changeOrder(me: Address, poolId: number, qty: bigint, step?: Step) {
    const { groupBuy } = need();
    step?.("Encrypting in your browser");
    const { handle, proof } = await encrypt64(me, groupBuy, qty);
    await this.send(me, groupBuy, groupBuyAbi, "changeOrder", [BigInt(poolId), handle, proof], step);
  }

  async cancelOrder(me: Address, poolId: number, step?: Step) {
    await this.send(me, need().groupBuy, groupBuyAbi, "cancelOrder", [BigInt(poolId)], step);
  }

  async closePool(me: Address, poolId: number, step?: Step) {
    await this.send(me, need().groupBuy, groupBuyAbi, "close", [BigInt(poolId)], step);
  }

  async finalizePool(me: Address, poolId: number, step?: Step) {
    const { groupBuy } = need();
    const h = await read<Hex>(groupBuy, groupBuyAbi, "tierHandleOf", [BigInt(poolId)]);
    step?.("Public decryption of the tier (KMS proof)");
    const { value, proof } = await publicDecrypt(me, h);
    await this.send(me, groupBuy, groupBuyAbi, "finalize", [BigInt(poolId), Number(value), proof], step);
    return Number(value);
  }

  async invoiceBatch(me: Address, poolId: number, count: number, step?: Step) {
    await this.send(me, need().groupBuy, groupBuyAbi, "invoiceBatch", [BigInt(poolId), BigInt(count)], step);
  }
}
