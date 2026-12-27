"use client";

import type { Address, Hex } from "viem";
import { walletClientFor } from "./chain";
import { keysFrom, SECRET_MESSAGE, type Keys } from "./keys";

const PLACE = "netting.unlock.";
const asking = new Map<Address, Promise<Keys>>();

/**
 * The firm's keys. Its own wallet signs one text for them, once for each browser tab. The signature
 * stays in this tab and is never sent anywhere: whoever has it can read and pay the firm's invoices.
 */
export function unlock(me: Address): Promise<Keys> {
  const open = asking.get(me);
  if (open) return open; // one question to the user, however many ask for it
  const keys = (async () => {
    const place = PLACE + me.toLowerCase();
    const signature = (sessionStorage.getItem(place) as Hex | null) ?? (await walletClientFor(me).signMessage({ account: me, message: SECRET_MESSAGE }));
    const made = keysFrom(signature);
    sessionStorage.setItem(place, signature);
    return made;
  })().finally(() => asking.delete(me));
  asking.set(me, keys);
  return keys;
}

export function lock() {
  for (const k of Object.keys(sessionStorage)) if (k.startsWith(PLACE)) sessionStorage.removeItem(k);
}
