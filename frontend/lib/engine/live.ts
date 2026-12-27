"use client";

/**
 * Live mode: Netting.sol, GroupBuy.sol and the ERC-7984 token on BSC testnet.
 * Reads are plain view calls (multicall). Amounts are handles; the Zama SDK decrypts only the
 * handles that the contract allows for the wallet that asks.
 *
 * A firm acts from many wallets, all made from its keys (lib/keys.ts): one for its account, and one
 * for each partner. `me` is always the firm's own wallet. It signs twice in its life here: for the
 * keys, and to open the account.
 */
import { encodeAbiParameters, getAbiItem, maxUint256, parseEventLogs, parseSignature, serializeSignature, type Abi, type Address, type Hex, type PrivateKeyAccount } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { groupBuyAbi, mintableErc20Abi, nettingAbi, tokenAbi, wrapperAbi } from "../abi";
import { Book, type Seen } from "../book";
import { decryptMany, encrypt, explain, host, publicClient, publicDecrypt, read, walletClientFor, write, type Plain, type Signer } from "../chain";
import { ADDR } from "../env";
import { sealCode, type Keys, type Use } from "../keys";
import { readEach, readNetting, type ChainAccount, type ChainCycle, type ChainInvoice } from "../reads";
import { groupOf, MemberState, type Amounts, type Cycle, type Invoice, type InvoiceStatus, type Pool, type PoolState, type Snapshot, type Tier } from "../types";
import type { Engine, Step, Terms } from "./types";

const lc = (a: string) => a.toLowerCase();
const euint64 = (value: bigint): Plain => ({ value, type: "euint64" });

function need() {
  if (!ADDR.netting || !ADDR.groupBuy || !ADDR.token) throw new Error("Contract addresses are not set.");
  return { netting: ADDR.netting, groupBuy: ADDR.groupBuy, token: ADDR.token };
}

export class LiveEngine implements Engine {
  kind = "live" as const;
  private keys: Keys | null;
  private book: Book;
  // from the last snapshot
  private accounts: ChainAccount[] = [];
  private invoices = new Map<number, Seen>();
  private cycles: ChainCycle[] = [];
  private members = new Map<string, Address>(); // `${poolId}:${firm}` -> its wallet in that pool
  private times = new Map<number, Pick<Cycle, "at" | "txHash">>();
  private clearerKey?: Promise<Hex>;

  /** Without keys, it sees what everyone sees. */
  constructor(keys: Keys | null) {
    this.keys = keys;
    this.book = new Book(keys);
  }

  // ---------------------------------------------------------------- reads

  async snapshot(me?: Address | null): Promise<Snapshot> {
    try {
      return await this.readAll(me);
    } catch (e) {
      throw new Error(explain(e));
    }
  }

  private async readAll(me?: Address | null): Promise<Snapshot> {
    const { netting, groupBuy } = need();
    await publicClient.getBlockNumber({ cacheTime: 0 }); // all that follows is from this block or later: what the bot or a partner did a moment ago is in
    const [{ invoices, accounts, cycles }, poolCount, block] = await Promise.all([
      readNetting(publicClient, netting),
      read<bigint>(groupBuy, groupBuyAbi, "poolCount"),
      publicClient.getBlock(),
    ]);
    const account = accounts.find((a) => me && lc(a.owner) === lc(me));
    if (account && this.keys && account.key !== this.keys.publicKey) {
      throw new Error("This wallet signs differently than on the day you opened your account, so Netting cannot reach your invoices. Sign in with the same wallet app as before.");
    }

    const [viewers, heads, members] = await Promise.all([
      readEach<readonly Address[]>(publicClient, netting, nettingAbi, "viewersOf", BigInt(invoices.length)),
      readEach<readonly [Address, bigint, bigint, number, number, number, number, bigint]>(publicClient, groupBuy, groupBuyAbi, "poolOf", poolCount),
      readEach<readonly Address[]>(publicClient, groupBuy, groupBuyAbi, "membersOf", poolCount),
    ]);
    const onChain = invoices.map((i, n) => ({ ...i, viewers: viewers[n] }));
    this.book.read(accounts, onChain, members.flat());
    this.accounts = accounts;
    this.cycles = cycles;
    this.invoices = new Map(onChain.map((i) => [i.id, this.book.invoice(i)]));

    return {
      invoices: onChain.map((i) => this.asInvoice(i, this.invoices.get(i.id)!)),
      pools: await Promise.all(heads.map((h, n) => this.readPool(n + 1, h, members[n]))),
      cycles: await Promise.all(cycles.map(async (c) => ({ id: c.id, ids: c.ids.map(Number), ...(await this.when(c)) }))),
      accounts: accounts.map((a) => a.owner),
      now: Number(block.timestamp),
      balance: account?.balance,
    };
  }

  private asInvoice(i: ChainInvoice, seen: Seen): Invoice {
    const { creditor, debtor, viewers, mine, sharedBy } = seen;
    return {
      id: i.id,
      creditor,
      debtor,
      viewers,
      mine,
      sharedBy,
      wallets: { creditor: i.creditor.wallet, debtor: i.debtor.wallet },
      clears: { creditor: i.creditor.clears, debtor: i.debtor.clears },
      dueDate: Number(i.dueDate),
      status: i.status as InvoiceStatus,
      poolId: i.poolId,
      handle: i.outstanding,
    };
  }

  private async readPool(id: number, head: readonly [Address, bigint, bigint, number, number, number, number, bigint], wallets: readonly Address[]): Promise<Pool> {
    const { groupBuy } = need();
    const [supplier, deadline, creditDays, tierCount, tierReached, state, activeMembers, nextToInvoice] = head;
    const each = <T>(functionName: string, args: (readonly unknown[])[]) =>
      publicClient.multicall({ contracts: args.map((a) => ({ address: groupBuy, abi: groupBuyAbi as Abi, functionName, args: [BigInt(id), ...a] })), allowFailure: false }) as Promise<T[]>;
    const [tiers, states, bills] = await Promise.all([
      each<{ minQty: bigint; unitPrice: bigint }>("tierOf", Array.from({ length: tierCount }, (_, i) => [i])),
      each<MemberState>("memberState", wallets.map((w) => [w])),
      each<bigint>("invoiceOf", wallets.map((w) => [w])),
    ]);
    const pool: Pool = {
      id,
      supplier: this.book.firm(supplier),
      deadline: Number(deadline),
      creditDays: Number(creditDays),
      tierReached,
      state: state as PoolState,
      activeMembers,
      nextToInvoice: Number(nextToInvoice),
      tiers: tiers.map((t) => ({ minQty: t.minQty, unitPrice: t.unitPrice })),
      members: [],
      memberState: {},
      invoiceOf: {},
    };
    wallets.forEach((w, i) => {
      const firm = this.book.firm(w);
      // A firm that cancelled can come back with another wallet: then that one counts.
      if (pool.memberState[lc(firm)] === MemberState.Active) return;
      if (!(lc(firm) in pool.memberState)) pool.members.push(firm);
      pool.memberState[lc(firm)] = states[i];
      if (bills[i]) pool.invoiceOf[lc(firm)] = Number(bills[i]);
      this.members.set(`${id}:${lc(firm)}`, w);
    });
    return pool;
  }

  /** When a loop was cleared, and its transaction. The contract keeps the block, so each is one small look-up. */
  private async when(c: ChainCycle) {
    const known = this.times.get(c.id);
    // ponytail: only the last 20 loops get a time and a link, older ones only their invoices
    if (known || c.id <= this.cycles.length - 20) return known;
    try {
      const at = { fromBlock: c.blockNumber, toBlock: c.blockNumber };
      const [block, logs] = await Promise.all([
        publicClient.getBlock({ blockNumber: c.blockNumber }),
        publicClient.getLogs({ address: need().netting, event: getAbiItem({ abi: nettingAbi, name: "CycleCleared" }), args: { cycleId: BigInt(c.id) }, ...at }),
      ]);
      const found = { at: Number(block.timestamp), txHash: logs[0]?.transactionHash };
      if (found.txHash) this.times.set(c.id, found); // no log: this node does not have the block yet
      return found;
    } catch {
      return undefined; // the next refresh tries again
    }
  }

  // ---------------------------------------------------------------- wallets

  private mine() {
    if (!this.keys) throw new Error("Unlock your account first.");
    return this.keys;
  }

  /** The wallet that holds my account. It is public that it is mine. */
  private app() {
    return privateKeyToAccount(this.mine().privateKey);
  }

  /** My wallet on an invoice. */
  private async on(id: number) {
    if (!this.invoices.has(id)) await this.snapshot();
    const seen = this.invoices.get(id);
    if (!seen?.key) throw new Error(`Your firm is not on invoice #${id}.`);
    return { ...seen, signer: privateKeyToAccount(seen.key) };
  }

  /** My wallet in a pool. A buyer must not act with the public one: that would show who buys. */
  private in(me: Address, poolId: number) {
    const wallet = this.members.get(`${poolId}:${lc(me)}`);
    const key = wallet && this.book.keyOf(wallet);
    return key ? privateKeyToAccount(key) : this.app();
  }

  /** Decrypts with every wallet that has something to read, all at the same time. */
  private async open(items: { handle: Hex; contract: Address; signer: PrivateKeyAccount }[], step?: Step): Promise<Record<string, bigint>> {
    step?.("Decrypting in your browser");
    const byWallet = new Map<Address, typeof items>();
    for (const i of items) byWallet.set(i.signer.address, [...(byWallet.get(i.signer.address) ?? []), i]);
    const parts = await Promise.all([...byWallet.values()].map((list) => decryptMany(list[0].signer, list)));
    return Object.assign({}, ...parts);
  }

  private async send(signer: Signer, address: Address, abi: Abi, fn: string, args: readonly unknown[], step?: Step, label = "Sending to BSC testnet") {
    step?.(label);
    return write(signer, address, abi, fn, args);
  }

  /** My side of an invoice or a pool, and an amount if there is one: encrypted together, with one proof. */
  private async side(signer: PrivateKeyAccount, contract: Address, clears: boolean, amount: bigint | null, step?: Step) {
    step?.("Encrypting in your browser");
    const { number, code } = this.mine();
    const key = await (this.clearerKey ??= read<Hex>(need().netting, nettingAbi, "clearerKey"));
    const { handles, proof } = await encrypt(signer, contract, [...(amount === null ? [] : [euint64(amount)]), { value: number, type: "euint128" }]);
    return { amount: handles[0], me: { clears, ...sealCode(code, key, signer.address), number: handles[handles.length - 1] }, proof };
  }

  // ---------------------------------------------------------------- decryption

  async revealInvoices(me: Address, ids: number[], step?: Step) {
    const { netting } = need();
    const invoices = await Promise.all(ids.map((id) => read<Omit<ChainInvoice, "id">>(netting, nettingAbi, "invoiceOf", [BigInt(id)])));
    if (ids.some((id) => !this.invoices.has(id))) await this.snapshot(me);
    const clear = await this.open(
      invoices.flatMap((i, n) => {
        const key = this.invoices.get(ids[n])?.key;
        const signer = key ? privateKeyToAccount(key) : this.app(); // not mine: Zama refuses, whichever wallet asks
        return [i.original, i.outstanding].map((handle) => ({ handle, contract: netting, signer }));
      }),
      step,
    );
    return Object.fromEntries(ids.map((id, n) => [id, { original: clear[invoices[n].original], outstanding: clear[invoices[n].outstanding], handle: invoices[n].outstanding }])) as Record<number, Amounts>;
  }

  async revealTaken(_me: Address, ids: number[], step?: Step) {
    const { netting } = need();
    const list = ids.flatMap((id) => {
      const c = this.cycles.find((x) => x.id === id);
      const seen = c?.ids.map((i) => this.invoices.get(Number(i))).find((s) => s?.mine === "creditor");
      return c && seen ? [{ id, handle: c.taken, contract: netting, signer: privateKeyToAccount(seen.key!) }] : [];
    });
    const clear = await this.open(list, step);
    return Object.fromEntries(list.map((l) => [l.id, clear[l.handle]]));
  }

  async revealBalance(_me: Address, step?: Step) {
    const { netting } = need();
    const app = this.app();
    const id = await read<bigint>(netting, nettingAbi, "accountIdOf", [app.address]);
    const { balance } = await read<Omit<ChainAccount, "id">>(netting, nettingAbi, "accountOf", [id]);
    return { value: (await this.open([{ handle: balance, contract: netting, signer: app }], step))[balance], handle: balance };
  }

  async revealOrder(me: Address, poolId: number, member: Address, step?: Step) {
    const { groupBuy } = need();
    const handle = await read<Hex>(groupBuy, groupBuyAbi, "orderOf", [BigInt(poolId), this.members.get(`${poolId}:${lc(member)}`) ?? member]);
    return (await this.open([{ handle, contract: groupBuy, signer: this.in(me, poolId) }], step))[handle];
  }

  // ---------------------------------------------------------------- account

  async openAccount(me: Address, step?: Step) {
    const { netting } = need();
    const { number, publicKey } = this.mine();
    const app = this.app();
    const message = await read<string>(netting, nettingAbi, "openingMessage", [app.address]);
    step?.("Confirm in your wallet. This costs nothing.");
    const signed = await walletClientFor(me).signMessage({ account: me, message });
    step?.("Encrypting in your browser");
    const { handles, proof } = await encrypt(app, netting, [{ value: number, type: "euint128" }]);
    const signature = serializeSignature(parseSignature(signed)); // some wallets end it with 0/1, the contract wants 27/28
    await this.send(app, netting, nettingAbi, "openAccount", [me, publicKey, handles[0], proof, signature], step);
  }

  /** Zama's cUSDCMock wraps an open test token (6 decimals, at most 1,000,000 a call): mint, wrap, pay in. */
  async faucet(_me: Address, amount: bigint, step?: Step) {
    const { token } = need();
    const app = this.app();
    const usdc = await read<Address>(token, wrapperAbi, "underlying");
    await this.send(app, usdc, mintableErc20Abi, "mint", [app.address, amount], step, "Making test USDC");
    if ((await read<bigint>(usdc, mintableErc20Abi, "allowance", [app.address, token])) < amount) {
      await this.send(app, usdc, mintableErc20Abi, "approve", [token, maxUint256], step, "Letting the private token take it");
    }
    await this.send(app, token, wrapperAbi, "wrap", [app.address, amount], step, "Turning it into private USDC");
    // All of it, by its ciphertext. If a step failed last time, what was left behind goes in too.
    const all = await read<Hex>(token, tokenAbi, "confidentialBalanceOf", [app.address]);
    await this.payIn(app, [all], step);
  }

  async deposit(me: Address, amount: bigint, step?: Step) {
    step?.("Encrypting in your browser");
    const { handles, proof } = await encrypt(me, need().token, [euint64(amount)]);
    await this.payIn(me, [handles[0], proof], step, "Confirm in your wallet");
  }

  private async payIn(from: Signer, amount: Hex[], step?: Step, label = "Paying it into your account") {
    const { netting, token } = need();
    const id = await read<bigint>(netting, nettingAbi, "accountIdOf", [this.app().address]);
    await this.send(from, token, tokenAbi, "confidentialTransferAndCall", [netting, ...amount, encodeAbiParameters([{ type: "uint256" }], [id])], step, label);
  }

  async withdraw(_me: Address, amount: bigint, step?: Step) {
    const { netting } = need();
    step?.("Encrypting in your browser");
    const { handles, proof } = await encrypt(this.app(), netting, [euint64(amount)]);
    await this.send(this.app(), netting, nettingAbi, "withdraw", [handles[0], proof], step);
  }

  // ---------------------------------------------------------------- invoices

  private pick(partner: Address, use: Use, fresh: boolean) {
    const { key, theirs } = this.book.pick(partner, use, fresh);
    return { signer: privateKeyToAccount(key), theirs };
  }

  async issue(_me: Address, debtor: Address, amount: bigint, dueDate: number, terms: Terms, step?: Step) {
    const { netting } = need();
    const { signer, theirs } = this.pick(debtor, "invoice", terms.fresh);
    const s = await this.side(signer, netting, terms.clears, amount, step);
    const r = await this.send(signer, netting, nettingAbi, "issue", [theirs, BigInt(dueDate), s.amount, s.me, s.proof], step);
    const ev = parseEventLogs({ abi: nettingAbi, logs: r.logs, eventName: "InvoiceIssued" })[0];
    return ev ? { id: Number(ev.args.id), handle: s.amount } : undefined;
  }

  async accept(_me: Address, id: number, clears: boolean, step?: Step) {
    const { netting } = need();
    const { signer } = await this.on(id);
    const s = await this.side(signer, netting, clears, null, step);
    await this.send(signer, netting, nettingAbi, "accept", [BigInt(id), s.me, s.proof], step);
  }

  async reject(_me: Address, id: number, step?: Step) {
    await this.send((await this.on(id)).signer, need().netting, nettingAbi, "reject", [BigInt(id)], step);
  }

  async close(_me: Address, id: number, step?: Step) {
    await this.send((await this.on(id)).signer, need().netting, nettingAbi, "close", [BigInt(id)], step);
  }

  /** To a wallet nobody has seen: one that is also on an invoice would tie the two invoices together. */
  async share(_me: Address, id: number, viewer: Address, step?: Step) {
    await this.send((await this.on(id)).signer, need().netting, nettingAbi, "share", [BigInt(id), this.pick(viewer, "view", true).theirs], step);
  }

  async pay(me: Address, id: number, amount: bigint, step?: Step) {
    const { netting } = need();
    const { signer, creditor } = await this.on(id);
    const owners = this.accounts.map((a) => a.owner);
    const [from, to] = [me, creditor].map((f) => BigInt(groupOf(owners, f)));
    step?.("Encrypting in your browser");
    const { handles, proof } = await encrypt(signer, netting, [euint64(amount)]);
    await this.send(signer, netting, nettingAbi, "pay", [BigInt(id), from, to, handles[0], proof], step);
  }

  // ---------------------------------------------------------------- clearing

  /** One transaction for each of my wallets on these invoices. */
  async setClearing(_me: Address, ids: number[], on: boolean, step?: Step) {
    const byWallet = new Map<Hex, number[]>();
    for (const id of ids) {
      const { key } = await this.on(id);
      byWallet.set(key!, [...(byWallet.get(key!) ?? []), id]);
    }
    let n = 0;
    for (const [key, list] of byWallet) {
      const label = byWallet.size > 1 ? `Partner ${++n} of ${byWallet.size}` : undefined;
      await this.send(privateKeyToAccount(key), need().netting, nettingAbi, "setClearing", [list.map(BigInt), on], step, label);
    }
  }

  async checkLoops(step?: Step) {
    step?.("Looking for loops");
    const r = await host.post("/api/clearing");
    const body = (await r.json().catch(() => ({}))) as { cleared?: number; error?: string };
    if (!r.ok) throw new Error(body.error ?? "Could not look for loops. Try again.");
    return body.cleared ?? 0;
  }

  // ---------------------------------------------------------------- group buy

  async openPool(_me: Address, tiers: Tier[], deadline: number, creditDays: number, clears: boolean, step?: Step) {
    const { groupBuy } = need();
    const s = await this.side(this.app(), groupBuy, clears, null, step);
    const r = await this.send(this.app(), groupBuy, groupBuyAbi, "openPool", [tiers, BigInt(deadline), BigInt(creditDays), s.me, s.proof], step);
    const ev = parseEventLogs({ abi: groupBuyAbi, logs: r.logs, eventName: "PoolOpened" })[0];
    return ev ? Number(ev.args.poolId) : undefined;
  }

  async join(_me: Address, poolId: number, qty: bigint, terms: Terms, step?: Step) {
    const { groupBuy } = need();
    const [supplier] = await read<readonly [Address]>(groupBuy, groupBuyAbi, "poolOf", [BigInt(poolId)]);
    const { signer } = this.pick(this.book.firm(supplier), "pool", terms.fresh);
    const s = await this.side(signer, groupBuy, terms.clears, qty, step);
    await this.send(signer, groupBuy, groupBuyAbi, "join", [BigInt(poolId), s.amount, s.me, s.proof], step);
  }

  async changeOrder(me: Address, poolId: number, qty: bigint, step?: Step) {
    const { groupBuy } = need();
    const signer = this.in(me, poolId);
    step?.("Encrypting in your browser");
    const { handles, proof } = await encrypt(signer, groupBuy, [euint64(qty)]);
    await this.send(signer, groupBuy, groupBuyAbi, "changeOrder", [BigInt(poolId), handles[0], proof], step);
  }

  async cancelOrder(me: Address, poolId: number, step?: Step) {
    await this.send(this.in(me, poolId), need().groupBuy, groupBuyAbi, "cancelOrder", [BigInt(poolId)], step);
  }

  async closePool(me: Address, poolId: number, step?: Step) {
    await this.send(this.in(me, poolId), need().groupBuy, groupBuyAbi, "close", [BigInt(poolId)], step);
  }

  async finalizePool(me: Address, poolId: number, step?: Step) {
    const { groupBuy } = need();
    const handle = await read<Hex>(groupBuy, groupBuyAbi, "tierHandleOf", [BigInt(poolId)]);
    step?.("Public decryption of the tier (KMS proof)");
    const { value, proof } = await publicDecrypt(this.in(me, poolId), handle);
    await this.send(this.in(me, poolId), groupBuy, groupBuyAbi, "finalize", [BigInt(poolId), Number(value), proof], step);
    return Number(value);
  }

  async invoiceBatch(me: Address, poolId: number, count: number, step?: Step) {
    await this.send(this.in(me, poolId), need().groupBuy, groupBuyAbi, "invoiceBatch", [BigInt(poolId), BigInt(count)], step);
  }
}
