"use client";

/**
 * App state: the engine (Demo or Live), who "I" am, the public snapshot, the amounts I have
 * decrypted this session, the firm directory, and a runner that shows each step of an action.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { ADDR, LIVE } from "./env";
import { DEMO_FIRMS, DEMO_POOL_META, CHIDI } from "./engine/demo";
import type { Engine, Step } from "./engine/types";
import { EMPTY, inOrder, stillCurrent, unnamed, type Amounts, type Firm, type PoolMeta, type Reading, type Snapshot } from "./types";
import { loadRate, useFx, type Fx } from "./fx";
import { useWallet } from "./wallet";
import { same, short } from "./format";
import type { Keys } from "./keys";

/** How far this firm is: signed out, signed in but its keys are locked, without an account, or ready to trade. */
export type Stage = "out" | "locked" | "new" | "ready";

export type Activity = { id: number; label: string; step: string; state: "run" | "ok" | "err"; error?: string };

type NetCtx = {
  live: boolean;
  engine: Engine | null;
  me: Address | null;
  setDemoMe: (a: Address) => void;
  stage: Stage;
  unlock: () => Promise<void>;
  unlocking: boolean;
  unlockError: string | null;
  snap: Snapshot;
  loading: boolean;
  loadError: string | null;
  refresh: () => Promise<void>;
  // decrypted this session, for `me` only; an amount that changed on chain is dropped
  amounts: Record<number, Amounts>;
  taken: Record<number, bigint>; // what each loop took off my invoices
  balance: bigint | null;
  orders: Record<string, bigint>; // `${poolId}:${member}`
  remember: (patch: Partial<{ amounts: Record<number, Amounts>; taken: Record<number, bigint>; balance: Reading; orders: Record<string, bigint> }>) => void;
  // clearing
  clearing: boolean; // may loops go through my next invoice?
  setClearing: (on: boolean) => void;
  checkLoops: () => Promise<void>; // in the background, after an invoice became active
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
  /** An action, then the amounts it changed. Two runs: if only the reading fails, nobody should think that the money did not move, and pay twice. */
  runThenRead: (label: string, act: (step: Step) => Promise<void>, done: string, read: (step: Step) => Promise<void>) => Promise<void>;
};

const Ctx = createContext<NetCtx | null>(null);

const ME_KEY = "netting.demo.me";
const FIRMS_KEY = "netting.firms.local";
const META_KEY = `netting.poolmeta.${ADDR.groupBuy ?? "local"}`; // a new contract counts its pools from 1 again
const CLEARING_KEY = "netting.clearing";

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
  const [reads] = useState(() => inOrder<Engine>());
  const [amounts, setAmounts] = useState<Record<number, Amounts>>({});
  const [taken, setTaken] = useState<Record<number, bigint>>({});
  const [balance, setBalance] = useState<Reading | null>(null);
  const [orders, setOrders] = useState<Record<string, bigint>>({});
  const [firms, setFirms] = useState<Record<string, Firm>>({});
  const [poolMeta, setPoolMeta] = useState<Record<number, PoolMeta>>({});
  const [activity, setActivity] = useState<Activity | null>(null);
  const seq = useRef(0);
  const fx = useFx();
  useEffect(() => void loadRate(), []);

  const me: Address | null = LIVE ? wallet.account : demoMe;

  // live only: the firm's keys, from one signature. Asked for right after sign-in.
  const [held, setHeld] = useState<{ of: Address; keys: Keys } | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const keys = held && held.of === me ? held.keys : null;
  const unlock = useCallback(async () => {
    const of = wallet.account;
    if (!LIVE || !of) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      setHeld({ of, keys: await (await import("./unlock")).unlock(of) });
    } catch (e) {
      setUnlockError(e instanceof Error ? ((e as { shortMessage?: string }).shortMessage ?? e.message) : String(e));
    } finally {
      setUnlocking(false);
    }
  }, [wallet.account]);
  useEffect(() => {
    // the wallet is the external system; state is set when it answers
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void unlock();
  }, [unlock]);

  // engine: loaded lazily so Demo mode never pulls in the chain code. Live: a new one for each firm's keys.
  useEffect(() => {
    let off = false;
    (async () => {
      const e = LIVE ? new (await import("./engine/live")).LiveEngine(keys) : new (await import("./engine/sim")).SimEngine();
      if (off) return;
      reads.from(null); // whatever is still on its way was read with other keys
      setEngine(e);
      setSnap(EMPTY); // what the last engine read was for other keys
      setLoading(true);
      if (!LIVE) setDemoMeState(readLocal<Address>(ME_KEY, CHIDI));
    })();
    return () => {
      off = true;
    };
  }, [keys, reads]);

  // before the new firm is on screen, so that nothing of the last one can come in between
  useLayoutEffect(() => reads.from(engine && { engine, me }), [engine, me, reads]);

  const shownBalance = useRef<Reading | null>(null);
  useEffect(() => void (shownBalance.current = balance), [balance]);

  const refresh = useCallback(async () => {
    const read = reads.ask();
    if (!read) return;
    const { engine, me, current } = read;
    try {
      const s = await engine.snapshot(me);
      if (!current()) return;
      setSnap(s);
      setAmounts((c) => stillCurrent(c, s.invoices));
      setLoadError(null);
      // Any payment in the group gives every balance a new ciphertext, so a shown balance is read again.
      if (me && shownBalance.current && shownBalance.current.handle !== s.balance) {
        const show = (b: Reading | null) => reads.isNow(me) && setBalance(b);
        engine.revealBalance(me).then(show, () => show(null));
      }
    } catch (e) {
      if (current()) setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current()) setLoading(false);
    }
  }, [reads]);

  useEffect(() => {
    // the chain (or the demo store) is the external system; refresh sets state after an await
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    if (!engine || !LIVE) return;
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [engine, me, refresh]);

  // a new "me" never sees the last one's decrypted values (reset during render, not in an effect)
  const [seenMe, setSeenMe] = useState<Address | null>(me);
  if (seenMe !== me) {
    setSeenMe(me);
    setAmounts({});
    setTaken({});
    setBalance(null);
    setOrders({});
  }

  // directory
  const loadNames = useCallback(async () => {
    try {
      const [f, m] = await Promise.all([fetch("/api/firms").then((r) => (r.ok ? r.json() : null)), fetch("/api/pools/meta").then((r) => (r.ok ? r.json() : null))]);
      if (f?.firms) setFirms((cur) => ({ ...cur, ...Object.fromEntries((f.firms as Firm[]).map((x) => [x.address.toLowerCase(), x])) }));
      if (m?.meta) setPoolMeta((cur) => ({ ...cur, ...Object.fromEntries((m.meta as PoolMeta[]).map((x) => [x.poolId, x])) }));
    } catch {
      /* directory is optional */
    }
  }, []);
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
    if (LIVE) void loadNames();
  }, [loadNames]);

  const nameOf = useCallback((a?: string) => (a ? firms[a.toLowerCase()]?.name ?? short(a) : ""), [firms]);

  // The app wallet signs in to the server, without a window. The server looks up on chain whose it is.
  const signIn = useCallback(async () => {
    if (!keys) return false;
    const { privateKeyToAccount } = await import("viem/accounts");
    for (let left = 4; ; left--) {
      const n = await fetch(`/api/auth/nonce?address=${keys.address}`);
      if (n.status === 503) return false;
      if (!n.ok) throw new Error("Could not start the sign-in.");
      const { message } = (await n.json()) as { message: string };
      const signature = await privateKeyToAccount(keys.privateKey).signMessage({ message });
      const v = await fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: keys.address, message, signature }) });
      if (v.ok) return true;
      // 403: no account. Right after opening one, the server's node may not have that block yet.
      if (v.status !== 403 || !left) throw new Error(((await v.json().catch(() => ({}))) as { error?: string }).error ?? "Sign-in failed.");
      await new Promise((r) => setTimeout(r, 1500));
    }
  }, [keys]);

  const postAuthed = useCallback(
    async (url: string, body: unknown) => {
      if (!LIVE || !me) return false;
      const send = () => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      // The server writes for the session's wallet, so a session left by another wallet must be replaced first.
      const s = (await fetch("/api/auth/session").then((x) => x.json()).catch(() => null)) as { address?: string | null } | null;
      if (s?.address && s.address.toLowerCase() !== me.toLowerCase() && !(await signIn())) return false;
      let r = await send();
      if (r.status === 503) return false;
      if (r.status === 401) {
        if (!(await signIn())) return false;
        r = await send();
      }
      // 403: not the supplier of that pool. Right after opening it, the server's node may not have that block yet.
      for (let left = 4; r.status === 403 && left; left--) {
        await new Promise((done) => setTimeout(done, 1500));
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

  const remember: NetCtx["remember"] = useCallback(
    (p) => {
      if (!reads.isNow(me)) return; // the firm was switched while this was decrypted
      if (p.amounts) setAmounts((c) => ({ ...c, ...p.amounts }));
      if (p.taken) setTaken((c) => ({ ...c, ...p.taken }));
      if (p.balance !== undefined) setBalance(p.balance);
      if (p.orders) setOrders((c) => ({ ...c, ...p.orders }));
    },
    [me, reads],
  );

  const running = useRef(false);
  const run = useCallback(async <T,>(label: string, fn: (step: Step) => Promise<T>) => {
    if (running.current) return undefined; // a double click must not bill twice, and one wallet cannot send two things at once
    running.current = true;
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
    } finally {
      running.current = false;
    }
  }, []);
  const runThenRead: NetCtx["runThenRead"] = useCallback(
    async (label, act, done, read) => {
      if (!(await run(label, (step) => act(step).then(() => true)))) return;
      await run(done, read);
      await refresh();
    },
    [run, refresh],
  );

  // clearing: what the firm last chose, else what it chose on the invoices it has
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is read after mount, like the directory
  useEffect(() => setChoices(readLocal(CLEARING_KEY, {})), []);
  const clearing = (me && choices[me.toLowerCase()]) ?? snap.invoices.some((i) => i.mine && i.clears[i.mine]);
  const setClearing = useCallback(
    (on: boolean) => {
      if (!me) return;
      const next = { ...readLocal<Record<string, boolean>>(CLEARING_KEY, {}), [me.toLowerCase()]: on };
      window.localStorage.setItem(CLEARING_KEY, JSON.stringify(next));
      setChoices(next);
    },
    [me],
  );
  const checkLoops = useCallback(async () => {
    // Nobody waits for this. The bot also runs on a timer, so a failure here only means later.
    const n = await engine?.checkLoops().catch(() => 0);
    if (n) await refresh();
  }, [engine, refresh]);

  const stage: Stage = !me ? "out" : LIVE && !keys ? "locked" : snap.accounts.some((a) => same(a, me)) ? "ready" : "new";

  // A name saved by a pool's supplier on an earlier contract must not show on a new pool with the same number.
  const shownMeta = useMemo(
    () => Object.fromEntries(Object.entries(poolMeta).filter(([id, m]) => !m.supplier || same(m.supplier, snap.pools.find((p) => p.id === Number(id))?.supplier))),
    [poolMeta, snap.pools],
  );
  // Something newer than the names: look again, with every snapshot until its name is there.
  const nameless = LIVE && unnamed(snap, firms, shownMeta);
  useEffect(() => {
    // the server is the external system; the names are set when it answers
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (nameless) void loadNames();
  }, [nameless, snap, loadNames]);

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
      stage,
      unlock,
      unlocking,
      unlockError,
      snap,
      loading,
      loadError,
      refresh,
      amounts,
      taken,
      balance: balance && balance.value,
      orders,
      remember,
      clearing,
      setClearing,
      checkLoops,
      firms,
      nameOf,
      saveFirm,
      poolMeta: shownMeta,
      savePoolMeta,
      activity,
      fx,
      run,
      runThenRead,
    }),
    [engine, me, setDemoMe, stage, unlock, unlocking, unlockError, snap, loading, loadError, refresh, amounts, taken, balance, orders, remember, clearing, setClearing, checkLoops, firms, nameOf, saveFirm, shownMeta, savePoolMeta, activity, fx, run, runThenRead],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useNet outside NetProvider");
  return c;
}
