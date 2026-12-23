"use client";

/**
 * App state: the engine (Demo or Live), who "I" am, the public snapshot, the amounts I have
 * decrypted this session, the firm directory, and a runner that shows each step of an action.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { LIVE } from "./env";
import { DEMO_FIRMS, DEMO_POOL_META, CHIDI } from "./engine/demo";
import type { Engine, Step } from "./engine/types";
import { EMPTY, stillCurrent, type Amounts, type Firm, type PoolMeta, type Reading, type Snapshot } from "./types";
import { loadRate, useFx, type Fx } from "./fx";
import { useWallet } from "./wallet";
import { short } from "./format";

export type Activity = { id: number; label: string; step: string; state: "run" | "ok" | "err"; error?: string };

type NetCtx = {
  live: boolean;
  engine: Engine | null;
  me: Address | null;
  setDemoMe: (a: Address) => void;
  snap: Snapshot;
  loading: boolean;
  loadError: string | null;
  refresh: () => Promise<void>;
  // decrypted this session, for `me` only; an amount, total or balance that changed on chain is dropped
  amounts: Record<number, Amounts>;
  cleared: bigint | null;
  balance: bigint | null;
  orders: Record<string, bigint>; // `${poolId}:${member}`
  remember: (patch: Partial<{ amounts: Record<number, Amounts>; cleared: Reading; balance: Reading; orders: Record<string, bigint> }>) => void;
  // directory
  firms: Record<string, Firm>;
  nameOf: (a?: string) => string;
  saveFirm: (name: string, trade: string) => Promise<"server" | "local">;
  poolMeta: Record<number, PoolMeta>;
  savePoolMeta: (m: PoolMeta) => Promise<void>;
  // actions
  activity: Activity | null;
  fx: Fx; // shown currency and USDC/NGN rate; amounts re-render when it changes
  run: <T>(label: string, fn: (step: Step) => Promise<T>) => Promise<T | undefined>;
};

const Ctx = createContext<NetCtx | null>(null);

const ME_KEY = "netting.demo.me";
const FIRMS_KEY = "netting.firms.local";
const META_KEY = "netting.poolmeta.local";

const readLocal = <T,>(k: string, d: T): T => {
  if (typeof window === "undefined") return d;
  try {
    return JSON.parse(window.localStorage.getItem(k) ?? "") as T;
  } catch {
    return d;
  }
};

export function NetProvider({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const [engine, setEngine] = useState<Engine | null>(null);
  const [demoMe, setDemoMeState] = useState<Address | null>(null);
  const [snap, setSnap] = useState<Snapshot>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<number, Amounts>>({});
  const [cleared, setCleared] = useState<Reading | null>(null);
  const [balance, setBalance] = useState<Reading | null>(null);
  const [orders, setOrders] = useState<Record<string, bigint>>({});
  const [firms, setFirms] = useState<Record<string, Firm>>({});
  const [poolMeta, setPoolMeta] = useState<Record<number, PoolMeta>>({});
  const [activity, setActivity] = useState<Activity | null>(null);
  const seq = useRef(0);
  const fx = useFx();
  useEffect(() => void loadRate(), []);

  const me: Address | null = LIVE ? wallet.account : demoMe;

  // engine: loaded lazily so Demo mode never pulls in the chain code
  useEffect(() => {
    let off = false;
    (async () => {
      const e = LIVE ? new (await import("./engine/live")).LiveEngine() : new (await import("./engine/sim")).SimEngine();
      if (off) return;
      setEngine(e);
      if (!LIVE) setDemoMeState(readLocal<Address>(ME_KEY, CHIDI));
    })();
    return () => {
      off = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!engine) return;
    try {
      const s = await engine.snapshot(me);
      setSnap(s);
      setAmounts((c) => stillCurrent(c, s.invoices));
      setCleared((c) => (c && c.handle === s.mine?.cleared ? c : null));
      setBalance((c) => (c && c.handle === s.mine?.balance ? c : null));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [engine, me]);

  useEffect(() => {
    // the chain (or the demo store) is the external system; refresh sets state after an await
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    if (!engine || !LIVE) return;
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [engine, refresh]);

  // a new "me" never sees the last one's decrypted values (reset during render, not in an effect)
  const [seenMe, setSeenMe] = useState<Address | null>(me);
  if (seenMe !== me) {
    setSeenMe(me);
    setAmounts({});
    setCleared(null);
    setBalance(null);
    setOrders({});
  }

  // directory
  useEffect(() => {
    const local = readLocal<Record<string, Firm>>(FIRMS_KEY, {});
    const base: Record<string, Firm> = {};
    if (!LIVE) DEMO_FIRMS.forEach((f) => (base[f.address.toLowerCase()] = { address: f.address, name: f.name, trade: f.trade }));
    // browser storage is read after mount so the server render and the first client render match
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFirms({ ...base, ...local });
    const localMeta = readLocal<Record<number, PoolMeta>>(META_KEY, {});
    const baseMeta: Record<number, PoolMeta> = {};
    if (!LIVE) DEMO_POOL_META.forEach((m) => (baseMeta[m.poolId] = m));
    setPoolMeta({ ...baseMeta, ...localMeta });
    if (!LIVE) return;
    (async () => {
      try {
        const [f, m] = await Promise.all([fetch("/api/firms").then((r) => (r.ok ? r.json() : null)), fetch("/api/pools/meta").then((r) => (r.ok ? r.json() : null))]);
        if (f?.firms) setFirms((cur) => ({ ...cur, ...Object.fromEntries((f.firms as Firm[]).map((x) => [x.address.toLowerCase(), x])) }));
        if (m?.meta) setPoolMeta((cur) => ({ ...cur, ...Object.fromEntries((m.meta as PoolMeta[]).map((x) => [x.poolId, x])) }));
      } catch {
        /* directory is optional */
      }
    })();
  }, []);

  const nameOf = useCallback((a?: string) => (a ? firms[a.toLowerCase()]?.name ?? short(a) : ""), [firms]);

  const signIn = useCallback(async (account: Address) => {
    const n = await fetch(`/api/auth/nonce?address=${account}`);
    if (n.status === 503) return false;
    if (!n.ok) throw new Error("Could not start the sign-in.");
    const { message } = (await n.json()) as { message: string };
    const { walletClientFor } = await import("./chain");
    const signature = await walletClientFor(account).signMessage({ account, message });
    const v = await fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: account, message, signature }) });
    if (!v.ok) throw new Error(((await v.json().catch(() => ({}))) as { error?: string }).error ?? "Sign-in failed.");
    return true;
  }, []);

  const postAuthed = useCallback(
    async (url: string, body: unknown) => {
      if (!LIVE || !me) return false;
      const send = () => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      // The server writes for the session's wallet, so a session left by another wallet must be replaced first.
      const s = (await fetch("/api/auth/session").then((x) => x.json()).catch(() => null)) as { address?: string | null } | null;
      if (s?.address && s.address.toLowerCase() !== me.toLowerCase() && !(await signIn(me))) return false;
      let r = await send();
      if (r.status === 503) return false;
      if (r.status === 401) {
        if (!(await signIn(me))) return false;
        r = await send();
      }
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The server refused.");
      return true;
    },
    [me, signIn],
  );

  const saveFirm = useCallback(
    async (name: string, trade: string) => {
      if (!me) throw new Error("Sign in first.");
      const f: Firm = { address: me, name: name.trim().slice(0, 60), trade: trade.trim().slice(0, 60) || undefined };
      const onServer = await postAuthed("/api/firms", f);
      const local = readLocal<Record<string, Firm>>(FIRMS_KEY, {});
      local[me.toLowerCase()] = f;
      window.localStorage.setItem(FIRMS_KEY, JSON.stringify(local));
      setFirms((cur) => ({ ...cur, [me.toLowerCase()]: f }));
      return onServer ? "server" : "local";
    },
    [me, postAuthed],
  );

  const savePoolMeta = useCallback(
    async (m: PoolMeta) => {
      await postAuthed("/api/pools/meta", m).catch(() => false);
      const local = readLocal<Record<number, PoolMeta>>(META_KEY, {});
      local[m.poolId] = m;
      window.localStorage.setItem(META_KEY, JSON.stringify(local));
      setPoolMeta((cur) => ({ ...cur, [m.poolId]: m }));
    },
    [postAuthed],
  );

  const remember: NetCtx["remember"] = useCallback((p) => {
    if (p.amounts) setAmounts((c) => ({ ...c, ...p.amounts }));
    if (p.cleared !== undefined) setCleared(p.cleared);
    if (p.balance !== undefined) setBalance(p.balance);
    if (p.orders) setOrders((c) => ({ ...c, ...p.orders }));
  }, []);

  const run = useCallback(async <T,>(label: string, fn: (step: Step) => Promise<T>) => {
    const id = ++seq.current;
    setActivity({ id, label, step: "Starting", state: "run" });
    try {
      const out = await fn((s) => setActivity((a) => (a && a.id === id ? { ...a, step: s } : a)));
      setActivity((a) => (a && a.id === id ? { ...a, step: "Done", state: "ok" } : a));
      setTimeout(() => setActivity((a) => (a && a.id === id ? null : a)), 2400);
      return out;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setActivity((a) => (a && a.id === id ? { ...a, state: "err", error: msg } : a));
      setTimeout(() => setActivity((a) => (a && a.id === id ? null : a)), 7000);
      return undefined;
    }
  }, []);

  const setDemoMe = useCallback((a: Address) => {
    setDemoMeState(a);
    window.localStorage.setItem(ME_KEY, JSON.stringify(a));
  }, []);

  const value = useMemo<NetCtx>(
    () => ({
      live: LIVE,
      engine,
      me,
      setDemoMe,
      snap,
      loading,
      loadError,
      refresh,
      amounts,
      cleared: cleared && cleared.value,
      balance: balance && balance.value,
      orders,
      remember,
      firms,
      nameOf,
      saveFirm,
      poolMeta,
      savePoolMeta,
      activity,
      fx,
      run,
    }),
    [engine, me, setDemoMe, snap, loading, loadError, refresh, amounts, cleared, balance, orders, remember, firms, nameOf, saveFirm, poolMeta, savePoolMeta, activity, fx, run],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useNet outside NetProvider");
  return c;
}
