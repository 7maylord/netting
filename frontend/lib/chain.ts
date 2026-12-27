"use client";

/**
 * Live mode plumbing: BSC testnet (chain 97) + Zama FHEVM.
 * Encryption and decryption run in the browser with @zama-fhe/sdk (web relayer).
 * The SDK loads after sign-in in live mode only, so Demo mode stays light.
 */
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  custom,
  encodeFunctionData,
  http,
  HttpRequestError,
  InvalidInputRpcError,
  keccak256,
  TimeoutError,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hex,
  type PrivateKeyAccount,
  type WalletClient,
} from "viem";
import { bscTestnet } from "viem/chains";
import { LIVE, RPC } from "./env";
import { steady } from "./reads";

export const publicClient = createPublicClient({ chain: bscTestnet, transport: steady(RPC) });

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

/** The wallet that signs. Privy sets it after sign-in; without Privy, the injected wallet is used. */
let activeProvider: EIP1193Provider | null = null;

export function setActiveProvider(p: EIP1193Provider | null) {
  activeProvider = p;
  sdks.clear(); // each is bound to its signer
}

export function getEthereum(): EIP1193Provider {
  if (activeProvider) return activeProvider;
  if (typeof window !== "undefined" && window.ethereum) return window.ethereum;
  throw new Error("Sign in first: no wallet is connected.");
}

export async function connectInjected(): Promise<Address> {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("No browser wallet found. Set NEXT_PUBLIC_PRIVY_APP_ID to sign in with Privy.");
  }
  const eth = window.ethereum;
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  await ensureBscTestnet(eth);
  setActiveProvider(eth);
  prepareEncryption(accounts[0]);
  return accounts[0];
}

export async function ensureBscTestnet(eth: EIP1193Provider) {
  const chainHex = "0x61"; // 97
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: chainHex,
          chainName: "BNB Smart Chain Testnet",
          nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
          rpcUrls: [RPC],
          blockExplorerUrls: ["https://testnet.bscscan.com"],
        },
      ],
    });
  }
}

/** Who signs: a firm's own wallet (its address), or a wallet that this browser made and has the key of. */
export type Signer = Address | PrivateKeyAccount;
const addressOf = (s: Signer) => (typeof s === "string" ? s : s.address);

export function walletClientFor(signer: Signer): WalletClient {
  return createWalletClient({ account: signer, chain: bscTestnet, transport: typeof signer === "string" ? custom(getEthereum()) : http(RPC) });
}

/** What only works in a browser on the site. The smoke test runs the same code in Node, with its own. */
export const host = {
  /** The encryption engine, and where it finds Zama's relayer and key files. */
  fhe: async (): Promise<{ relayer: unknown; url?: string }> => ({ relayer: (await import("@zama-fhe/sdk/web")).web(), url: `${window.location.origin}/api/zama` }),
  /** Without the session cookie: these routes must not learn which firm is asking. */
  post: (path: "/api/gas" | "/api/clearing", body?: unknown) =>
    fetch(path, { method: "POST", credentials: "omit", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }),
};

// ---------------------------------------------------------------- FHE (lazy)

export type Plain = { value: bigint; type: "euint64" | "euint128" };

type Sdk = {
  relayer: { encryptValues: (p: { values: []; contractAddress: Address; userAddress: Address; options: { signal: AbortSignal } }) => Promise<unknown> };
  encrypt: (p: {
    values: Plain[];
    contractAddress: Address;
    userAddress: Address;
  }) => Promise<{ encryptedValues: Hex[]; inputProof: Hex }>;
  decryption: {
    decryptValues: (
      input: { encryptedValue: Hex; contractAddress: Address }[],
    ) => Promise<Record<Hex, bigint | boolean | string>>;
    decryptPublicValues: (
      values: Hex[],
    ) => Promise<{ clearValues: Record<Hex, bigint | boolean | string>; decryptionProof: Hex }>;
  };
};

let fhe: ReturnType<typeof host.fhe> | null = null; // one for all wallets: its worker and key files load once
const sdks = new Map<Address, Promise<Sdk>>(); // one per wallet: it signs that wallet's requests to decrypt

function getSdk(signer: Signer): Promise<Sdk> {
  const address = addressOf(signer);
  const have = sdks.get(address);
  if (have) return have;
  const made = (async () => {
    const [{ ZamaSDK }, { createConfig }, chains, { relayer, url }] = await Promise.all([
      import("@zama-fhe/sdk"),
      import("@zama-fhe/sdk/viem"),
      import("@zama-fhe/sdk/chains"),
      (fhe ??= host.fhe()),
    ]);
    const chain = { ...chains.bscTestnet, network: RPC, ...(url && { relayerUrl: url }) } as const;
    const config = createConfig({
      chains: [chain],
      publicClient: publicClient as never,
      walletClient: walletClientFor(signer) as never,
      ...(typeof signer === "string" && { ethereum: getEthereum() }),
      relayers: { [chain.id]: relayer as never },
    });
    return new ZamaSDK(config) as unknown as Sdk;
  })();
  sdks.set(address, made);
  made.catch(() => {
    sdks.delete(address);
    fhe = null;
  });
  return made;
}

/**
 * Does the slow part of the first encryption (worker, key files, on-chain key check) right after sign-in.
 * The SDK has no call for this. It finishes that setup before it looks at the signal, so a request that
 * is already aborted does the setup and stops: nothing is encrypted or sent. Any failure is left for
 * the first real encryption, which runs the setup again and reports it.
 */
export function prepareEncryption(account: Address) {
  if (!LIVE) return;
  getSdk(account)
    .then((sdk) => sdk.relayer.encryptValues({ values: [], contractAddress: account, userAddress: account, options: { signal: AbortSignal.abort() } }))
    .catch(() => {});
}

const ZERO = /^0x0+$/;

/** Zama's own messages are long and technical: they go to the console, and the page gets a sentence. */
const plainly = (what: string) => (e: unknown): never => {
  if (/not entitled to decrypt/.test(String((e as Error)?.message))) throw new Error("Refused. Your firm is not allowed to read this amount, so it stays encrypted.");
  console.error(e);
  throw new Error(`${what} did not work. Zama's network may be busy: try again in a few minutes.`);
};

/** Encrypts values for one contract. Only a transaction of `signer` can use them. One proof for all. */
export async function encrypt(signer: Signer, contract: Address, values: Plain[]) {
  const sdk = await getSdk(signer);
  const [{ encryptedValues, inputProof }] = await Promise.all([
    sdk.encrypt({ values, contractAddress: contract, userAddress: addressOf(signer) }).catch(plainly("Encrypting")),
    fuel(addressOf(signer), USUAL_GAS).catch(() => {}), // for the transaction that comes next: this takes long enough for the money to arrive
  ]);
  return { handles: encryptedValues, proof: inputProof };
}

/** Decrypts many handles in one request (one signature). Zero handles read as 0. */
export async function decryptMany(signer: Signer, items: { handle: Hex; contract: Address }[]) {
  const out: Record<string, bigint> = {};
  const todo = items.filter((i) => !ZERO.test(i.handle));
  items.filter((i) => ZERO.test(i.handle)).forEach((i) => (out[i.handle] = 0n));
  for (let k = 0; k < todo.length; k += 50) {
    const sdk = await getSdk(signer);
    const chunk = todo.slice(k, k + 50);
    const res = await sdk.decryption
      .decryptValues(chunk.map((c) => ({ encryptedValue: c.handle, contractAddress: c.contract })))
      .catch(plainly("Decrypting"));
    for (const c of chunk) out[c.handle] = BigInt(res[c.handle] as bigint);
  }
  return out;
}

export async function publicDecrypt(signer: Signer, handle: Hex) {
  const sdk = await getSdk(signer);
  const res = await sdk.decryption.decryptPublicValues([handle]).catch(plainly("Decrypting"));
  return { value: BigInt(res.clearValues[handle] as bigint), proof: res.decryptionProof };
}

// ---------------------------------------------------------------- writes and reads

/**
 * Test BNB for gas comes from the site. If the firm sent it from its own wallet, everyone could see
 * which firm a partner wallet belongs to.
 */
async function fuel(address: Address, gas: bigint) {
  const enough = async () => (await publicClient.getBalance({ address })) >= gas * (await publicClient.getGasPrice());
  if (await enough()) return;
  const r = await host.post("/api/gas", { address, gas: Number(gas) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Could not get test BNB for gas. Try again.");
  for (let i = 0; i < 20 && !(await enough()); i++) await new Promise((done) => setTimeout(done, 500));
}

/** What most actions need, with room. A payment across two groups can need more: then `write` asks for the rest. */
const USUAL_GAS = 2_000_000n;

const offline = (e: unknown) => e instanceof BaseError && Boolean(e.walk((x) => x instanceof HttpRequestError || x instanceof TimeoutError));

/** Tries again for six seconds when the connection or the node fails. Only for what is safe to repeat. */
async function patiently<T>(ask: () => Promise<T>): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await ask();
    } catch (e) {
      if (n === 4) throw e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** n));
    }
  }
}

const UNSURE = "The connection dropped while this was on its way. It may have gone through, so look before you send it again.";

/** The same signed bytes go out until the chain has them. It takes them once, so a lost answer never bills a partner twice. */
async function sendSigned(serializedTransaction: Hex) {
  const hash = keccak256(serializedTransaction);
  await patiently(() =>
    publicClient.sendRawTransaction({ serializedTransaction }).catch(async (e) => {
      if (!(await publicClient.getTransaction({ hash }).catch(() => null))) throw e;
    }),
  ).catch((e) => {
    throw offline(e) ? new Error(UNSURE) : e;
  });
  return hash;
}

export async function write(signer: Signer, address: Address, abi: Abi, functionName: string, args: readonly unknown[]) {
  const from = addressOf(signer);
  try {
    // A call that would revert fails here, before it costs anything. Only the address: with a key, viem
    // adds the gas price, and the node refuses a wallet that has no gas money yet.
    const [estimate, gasPrice, has, nonce] = await Promise.all([
      publicClient.estimateContractGas({ address, abi, functionName, args, account: from }),
      publicClient.getGasPrice(),
      publicClient.getBalance({ address: from }),
      publicClient.getTransactionCount({ address: from, blockTag: "pending" }),
    ]);
    const gas = (estimate * 12n) / 10n;
    if (has < gas * gasPrice) await fuel(from, gas);
    const mine = typeof signer !== "string";
    const hash = mine
      ? await sendSigned(await signer.signTransaction({ type: "legacy", chainId: bscTestnet.id, to: address, data: encodeFunctionData({ abi, functionName, args }), gas, gasPrice, nonce }))
      : await walletClientFor(signer).writeContract({ address, abi, functionName, args, account: signer, chain: bscTestnet, gas, gasPrice });
    const receipt = await patiently(() => publicClient.waitForTransactionReceipt({ hash, pollingInterval: 400, timeout: 30_000, checkReplacement: !mine })).catch(() => {
      throw new Error(UNSURE);
    });
    if (receipt.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
    return receipt;
  } catch (e) {
    throw new Error(explain(e));
  }
}

export async function read<T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) {
  return (await publicClient.readContract({ address, abi, functionName, args }).catch((e) => {
    throw new Error(explain(e));
  })) as T;
}

/** A short sentence: the contract's error name, or what the node said. */
export function explain(e: unknown): string {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name) return `The contract refused: ${name}${revert.data?.args?.length ? ` (${revert.data.args.join(", ")})` : ""}.`;
    }
    if (offline(e)) return "No answer from the network. Check your connection and try again.";
    // viem calls whatever it does not know "Missing or invalid parameters"
    if (e.walk((x) => x instanceof InvalidInputRpcError)) return `The network refused it: ${e.details}.`;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}
