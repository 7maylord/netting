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
  http,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hex,
  type WalletClient,
} from "viem";
import { bscTestnet } from "viem/chains";
import { LIVE, RPC } from "./env";

export const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

/** The wallet that signs. Privy sets it after sign-in; without Privy, the injected wallet is used. */
let activeProvider: EIP1193Provider | null = null;

export function setActiveProvider(p: EIP1193Provider | null) {
  activeProvider = p;
  sdkPromise = null; // the FHE SDK binds to the signer, so rebuild it for a new wallet
  sdkAccount = null;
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

export function walletClientFor(account: Address): WalletClient {
  return createWalletClient({ account, chain: bscTestnet, transport: custom(getEthereum()) });
}

// ---------------------------------------------------------------- FHE (lazy)

type Sdk = {
  relayer: { encryptValues: (p: { values: []; contractAddress: Address; userAddress: Address; options: { signal: AbortSignal } }) => Promise<unknown> };
  encrypt: (p: {
    values: { value: bigint; type: "euint64" }[];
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

let sdkPromise: Promise<Sdk> | null = null;
let sdkAccount: Address | null = null;

async function getSdk(account: Address): Promise<Sdk> {
  if (sdkPromise && sdkAccount === account) return sdkPromise;
  sdkAccount = account;
  sdkPromise = (async () => {
    const [{ ZamaSDK }, { web }, { createConfig }, chains] = await Promise.all([
      import("@zama-fhe/sdk"),
      import("@zama-fhe/sdk/web"),
      import("@zama-fhe/sdk/viem"),
      import("@zama-fhe/sdk/chains"),
    ]);
    const chain = { ...chains.bscTestnet, network: RPC, relayerUrl: `${window.location.origin}/api/zama` } as const;
    const config = createConfig({
      chains: [chain],
      publicClient: publicClient as never,
      walletClient: walletClientFor(account) as never,
      ethereum: getEthereum(),
      relayers: { [chain.id]: web() },
    });
    return new ZamaSDK(config) as unknown as Sdk;
  })();
  sdkPromise.catch(() => {
    sdkPromise = null;
  });
  return sdkPromise;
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

export async function encrypt64(account: Address, contract: Address, value: bigint) {
  const sdk = await getSdk(account);
  const { encryptedValues, inputProof } = await sdk.encrypt({
    values: [{ value, type: "euint64" }],
    contractAddress: contract,
    userAddress: account,
  });
  return { handle: encryptedValues[0], proof: inputProof };
}

/** Decrypts many handles in one request (one wallet signature). Zero handles read as 0. */
export async function decryptMany(account: Address, items: { handle: Hex; contract: Address }[]) {
  const out: Record<string, bigint> = {};
  const todo = items.filter((i) => !ZERO.test(i.handle));
  items.filter((i) => ZERO.test(i.handle)).forEach((i) => (out[i.handle] = 0n));
  for (let k = 0; k < todo.length; k += 50) {
    const sdk = await getSdk(account);
    const chunk = todo.slice(k, k + 50);
    const res = await sdk.decryption
      .decryptValues(chunk.map((c) => ({ encryptedValue: c.handle, contractAddress: c.contract })))
      .catch((e) => {
        throw /not entitled to decrypt/.test(String(e?.message)) ? new Error("Refused. This wallet is not allowed to read this amount, so it stays encrypted.") : e;
      });
    for (const c of chunk) out[c.handle] = BigInt(res[c.handle] as bigint);
  }
  return out;
}

export async function publicDecrypt(account: Address, handle: Hex) {
  const sdk = await getSdk(account);
  const res = await sdk.decryption.decryptPublicValues([handle]);
  return { value: BigInt(res.clearValues[handle] as bigint), proof: res.decryptionProof };
}

// ---------------------------------------------------------------- writes and reads

export async function write(account: Address, address: Address, abi: Abi, functionName: string, args: readonly unknown[]) {
  const wc = walletClientFor(account);
  try {
    const { request } = await publicClient.simulateContract({ address, abi, functionName, args, account });
    const hash = await wc.writeContract(request as never);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
    return receipt;
  } catch (e) {
    throw new Error(explain(e));
  }
}

export async function read<T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) {
  return (await publicClient.readContract({ address, abi, functionName, args })) as T;
}

/** Turns a revert into a short sentence with the contract's error name. */
export function explain(e: unknown): string {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name) return `The contract refused: ${name}${revert.data?.args?.length ? ` (${revert.data.args.join(", ")})` : ""}.`;
    }
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}
