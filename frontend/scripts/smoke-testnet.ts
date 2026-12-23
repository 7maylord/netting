/**
 * Smoke test on BSC testnet, with real FHE: three firms, a loop of invoices, one clearing, one payment.
 *   pnpm smoke      needs TEST_PK_A, TEST_PK_B, TEST_PK_C in .env.test.local (testnet wallets with some tBNB)
 * A owes B 400, B owes C 300, C owes A 250. Clearing takes 250 off each. Then A pays B 100.
 * Every number is decrypted by the firms themselves and checked. The invoices are closed at the end.
 */
import assert from "node:assert/strict";
import { ZamaSDK } from "@zama-fhe/sdk";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { node } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/viem";
import { maxUint256, parseEventLogs, type Address, type Hex } from "viem";
import { mintableErc20Abi, nettingAbi, tokenAbi, wrapperAbi } from "../lib/abi";
import { ADDR } from "../lib/env";
import { serverClient } from "../lib/server/chain";
import { serverEnv } from "../lib/server/env";
import { send, walletFrom } from "./wallet";

const netting = ADDR.netting!;
const token = ADDR.token!;
const pc = serverClient();
const usd = (n: number) => BigInt(n) * 1_000_000n;
const ZERO = /^0x0+$/;
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${s}`);

function firm(name: string, env: string) {
  const wallet = walletFrom(env);
  const address = wallet.account.address;
  const chain = { ...bscTestnet, network: serverEnv().rpc } as const;
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient: pc as never, walletClient: wallet as never, relayers: { [chain.id]: node() } }));
  return {
    name,
    address,
    call: (abi: Parameters<typeof send>[2], fn: string, args: readonly unknown[], to: Address = netting) => send(wallet, to, abi, fn, args),
    async encrypt(value: bigint) {
      const r = await sdk.encrypt({ values: [{ value, type: "euint64" }], contractAddress: netting, userAddress: address });
      return [r.encryptedValues[0], r.inputProof] as const;
    },
    async decrypt(handles: Hex[], contract: Address = netting) {
      const live = handles.filter((h) => !ZERO.test(h));
      const r = live.length ? await sdk.decryption.decryptValues(live.map((h) => ({ encryptedValue: h, contractAddress: contract }))) : {};
      return handles.map((h) => (ZERO.test(h) ? 0n : BigInt((r as Record<Hex, bigint>)[h])));
    },
  };
}
type Firm = ReturnType<typeof firm>;

const outstanding = (id: bigint) => pc.readContract({ address: netting, abi: nettingAbi, functionName: "outstandingOf", args: [id] });
const clearedTotal = async (f: Firm) => (await f.decrypt([await pc.readContract({ address: netting, abi: nettingAbi, functionName: "clearedTotalOf", args: [f.address] })]))[0];
const balance = async (f: Firm) => (await f.decrypt([(await pc.readContract({ address: token, abi: tokenAbi, functionName: "confidentialBalanceOf", args: [f.address] })) as Hex], token))[0];

const [A, B, C] = [firm("A", "TEST_PK_A"), firm("B", "TEST_PK_B"), firm("C", "TEST_PK_C")];
const firms = [A, B, C];
// loop order: the creditor of each is the debtor of the next
const edges = [
  { debtor: A, creditor: B, amount: usd(400), after: usd(150) },
  { debtor: B, creditor: C, amount: usd(300), after: usd(50) },
  { debtor: C, creditor: A, amount: usd(250), after: 0n },
];
const ids: bigint[] = [];

try {
  // Each firm sends one transaction per step, so the three can go at the same time.
  const issued = await Promise.all(
    edges.map(async (e) => {
      const [handle, proof] = await e.creditor.encrypt(e.amount);
      const r = await e.creditor.call(nettingAbi, "issue", [e.debtor.address, handle, proof, BigInt(Math.floor(Date.now() / 1000) + 30 * 86400)]);
      const id = parseEventLogs({ abi: nettingAbi, logs: r.logs, eventName: "InvoiceIssued" })[0].args.id;
      ids.push(id);
      return id;
    }),
  );
  log(`issued invoices ${issued.join(", ")} with encrypted amounts`);

  await Promise.all(
    edges.map(async (e, i) => {
      await e.debtor.call(nettingAbi, "accept", [issued[i]]);
      const others = firms.filter((f) => f !== e.debtor).map((f) => f.address);
      const on = await Promise.all(others.map((o) => pc.readContract({ address: netting, abi: nettingAbi, functionName: "trusts", args: [e.debtor.address, o] })));
      const missing = others.filter((_, k) => !on[k]);
      if (missing.length) await e.debtor.call(nettingAbi, "setClearingPeers", [missing, true]);
    }),
  );
  log("accepted, and every firm accepts the others for clearing");

  const before = await Promise.all(firms.map(clearedTotal));
  const r = await A.call(nettingAbi, "clear", [issued]);
  log(`cleared the loop: ${r.transactionHash}`);

  const handles = await Promise.all(issued.map(outstanding));
  await Promise.all(
    edges.map(async (e, i) => {
      for (const f of [e.debtor, e.creditor]) assert.deepEqual(await f.decrypt([handles[i]]), [e.after], `invoice ${issued[i]} read by ${f.name}`);
      const outsider = firms.find((f) => f !== e.debtor && f !== e.creditor)!;
      await assert.rejects(outsider.decrypt([handles[i]]), { name: "NotEntitledError" }, `${outsider.name} must not read invoice ${issued[i]}`);
    }),
  );
  const after = await Promise.all(firms.map(clearedTotal));
  after.forEach((v, i) => assert.equal(v - before[i], usd(250), `cleared total of ${firms[i].name}`));
  log("both firms on each invoice decrypt 150, 50 and 0 left; each cleared total went up by 250; the third firm is refused");

  const pay = usd(100);
  let balA = await balance(A);
  const balB = await balance(B);
  if (balA < pay) {
    const erc20 = await pc.readContract({ address: token, abi: wrapperAbi, functionName: "underlying" });
    await A.call(mintableErc20Abi, "mint", [A.address, usd(1000)], erc20);
    await A.call(mintableErc20Abi, "approve", [token, maxUint256], erc20);
    await A.call(wrapperAbi, "wrap", [A.address, usd(1000)], token);
    balA = await balance(A);
    log("A got test tokens");
  }
  if (!(await pc.readContract({ address: token, abi: tokenAbi, functionName: "isOperator", args: [A.address, netting] }))) {
    await A.call(tokenAbi, "setOperator", [netting, 2 ** 48 - 1], token);
  }
  await A.call(nettingAbi, "pay", [issued[0], ...(await A.encrypt(pay))]);
  const [left, balA2, balB2] = await Promise.all([outstanding(issued[0]).then((h) => B.decrypt([h])), balance(A), balance(B)]);
  assert.equal(left[0], usd(50), "left after the payment");
  assert.equal(balA - balA2, pay, "A paid");
  assert.equal(balB2 - balB, pay, "B was paid");
  log("A paid B 100: 50 left, and both balances moved by 100");
} finally {
  // Leave no invoices behind that would add loops to the shared testnet graph.
  const closed = await Promise.allSettled(ids.map(async (id) => {
    const [creditor] = await pc.readContract({ address: netting, abi: nettingAbi, functionName: "invoiceOf", args: [id] });
    await firms.find((f) => f.address.toLowerCase() === creditor.toLowerCase())!.call(nettingAbi, "close", [id]);
  }));
  log(`closed ${closed.filter((c) => c.status === "fulfilled").length} of ${ids.length} invoices`);
}
log("PASS");
process.exit(0);
