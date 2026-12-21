"use client";

/**
 * Wallet sign-in.
 * - With NEXT_PUBLIC_PRIVY_APP_ID set: Privy (email or an external wallet; an embedded
 *   wallet is made for users who have none). The chosen wallet is put on chain 97 and its
 *   EIP-1193 provider is handed to lib/chain.ts, which signs and runs the FHE SDK with it.
 * - Without it: the injected browser wallet (MetaMask, Rabby, ...), so the site still builds and runs.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { PrivyProvider, useLogin, usePrivy, useWallets } from "@privy-io/react-auth";
import { bscTestnet } from "viem/chains";
import { PRIVY_APP_ID } from "./env";
import type { Address } from "viem";


type WalletCtx = {
  mode: "privy" | "injected";
  ready: boolean;
  account: Address | null;
  label: string | null; // email or wallet kind, shown beside the address
  connecting: boolean;
  error: string | null;
  connect: () => Promise<Address | null>;
  disconnect: () => Promise<void>;
};

const Ctx = createContext<WalletCtx>({
  mode: "injected",
  ready: false,
  account: null,
  label: null,
  connecting: false,
  error: null,
  connect: async () => null,
  disconnect: async () => {},
});

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------- Privy

function PrivyBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, logout, user } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const [account, setAccount] = useState<Address | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiters = useRef<((a: Address | null) => void)[]>([]);

  const settle = useCallback((a: Address | null) => {
    const list = waiters.current;
    waiters.current = [];
    list.forEach((r) => r(a));
  }, []);

  const { login } = useLogin({
    onError: (code) => {
      setConnecting(false);
      if (code !== "exited_auth_flow") setError(`Sign-in failed (${code}).`);
      settle(null);
    },
  });

  // Pick the wallet that signs: the user's linked wallet if it is connected, else the first one.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { setActiveProvider } = await import("./chain");
      if (!ready || !authenticated || !walletsReady || wallets.length === 0) {
        if (ready && !authenticated) {
          setActiveProvider(null);
          setAccount(null);
        }
        return;
      }
      const preferred = user?.wallet?.address?.toLowerCase();
      const w = wallets.find((x) => x.address.toLowerCase() === preferred) ?? wallets[0];
      try {
        setConnecting(true);
        await w.switchChain(bscTestnet.id);
        const provider = await w.getEthereumProvider();
        if (cancelled) return;
        setActiveProvider(provider as unknown as Parameters<typeof setActiveProvider>[0]);
        setAccount(w.address as Address);
        setError(null);
        settle(w.address as Address);
      } catch (e) {
        if (!cancelled) {
          setError(`Could not switch to BSC testnet: ${msg(e)}`);
          settle(null);
        }
      } finally {
        if (!cancelled) setConnecting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, authenticated, walletsReady, wallets, user?.wallet?.address, settle]);

  const connect = useCallback(() => {
    if (account) return Promise.resolve(account);
    setError(null);
    return new Promise<Address | null>((resolve) => {
      waiters.current.push(resolve);
      if (!authenticated) {
        setConnecting(true);
        login();
      }
    });
  }, [account, authenticated, login]);

  const disconnect = useCallback(async () => {
    const { setActiveProvider } = await import("./chain");
    setActiveProvider(null);
    setAccount(null);
    await logout();
  }, [logout]);

  const label = user?.email?.address ?? (user?.wallet?.walletClientType === "privy" ? "embedded" : null);

  return (
    <Ctx.Provider
      value={{ mode: "privy", ready, account, label, connecting, error, connect, disconnect }}
    >
      {children}
    </Ctx.Provider>
  );
}

// ---------------------------------------------------------------- injected fallback

function InjectedWallet({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Address | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const { connectInjected } = await import("./chain");
      const a = await connectInjected();
      setAccount(a);
      return a;
    } catch (e) {
      setError(msg(e));
      return null;
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    const { setActiveProvider } = await import("./chain");
    setActiveProvider(null);
    setAccount(null);
  }, []);

  return (
    <Ctx.Provider
      value={{ mode: "injected", ready: true, account, label: null, connecting, error, connect, disconnect }}
    >
      {children}
    </Ctx.Provider>
  );
}

// ---------------------------------------------------------------- provider

export function WalletProvider({ children }: { children: ReactNode }) {
  if (!PRIVY_APP_ID) return <InjectedWallet>{children}</InjectedWallet>;
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        appearance: {
          theme: "dark",
          accentColor: "#D2452E",
          logo: "/logo-wordmark.svg",
          landingHeader: "Enter Netting",
          loginMessage: "Sign in to trade on credit without showing your books.",
          showWalletLoginFirst: false,
        },
        loginMethods: ["email", "wallet"],
        defaultChain: bscTestnet,
        supportedChains: [bscTestnet],
        embeddedWallets: { ethereum: { createOnLogin: "users-without-wallets" } },
      }}
    >
      <PrivyBridge>{children}</PrivyBridge>
    </PrivyProvider>
  );
}

export const useWallet = () => useContext(Ctx);
