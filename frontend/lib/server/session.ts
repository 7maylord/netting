import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { serverEnv } from "./env";

/**
 * Wallet session for the Netting server (firm names and pool product names).
 * 1. GET /api/auth/nonce gives a message with a one-time nonce (kept in an httpOnly cookie).
 * 2. The wallet signs it. POST /api/auth/verify checks the signature and sets a signed session cookie.
 * The cookie holds only the address and an expiry, signed with SESSION_SECRET (HMAC-SHA256).
 */
const SESSION = "net_session";
const NONCE = "net_nonce";
const TTL = 12 * 60 * 60; // 12 hours

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (data: string) => createHmac("sha256", serverEnv().sessionSecret).update(data).digest("base64url");

export function signInMessage(address: string, nonce: string, issuedAt: string) {
  return [
    "Sign in to Netting.",
    "",
    "This signature lets the Netting server save your firm name and pool product names.",
    "It does not send a transaction and costs no gas.",
    "",
    `Address: ${address.toLowerCase()}`,
    `Nonce: ${nonce}`,
    `Issued: ${issuedAt}`,
  ].join("\n");
}

export async function newNonce() {
  const nonce = randomBytes(16).toString("hex");
  const jar = await cookies();
  jar.set(NONCE, nonce, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 300, path: "/" });
  return nonce;
}

export async function takeNonce() {
  const jar = await cookies();
  const n = jar.get(NONCE)?.value ?? null;
  jar.delete(NONCE);
  return n;
}

export async function startSession(address: string) {
  const payload = b64(JSON.stringify({ a: address.toLowerCase(), exp: Math.floor(Date.now() / 1000) + TTL }));
  const jar = await cookies();
  jar.set(SESSION, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: TTL,
    path: "/",
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION);
}

/** The signed-in wallet address, or null. */
export async function sessionAddress(): Promise<`0x${string}` | null> {
  if (!serverEnv().sessionSecret) return null;
  const raw = (await cookies()).get(SESSION)?.value;
  if (!raw) return null;
  const [payload, mac] = raw.split(".");
  if (!payload || !mac) return null;
  const want = Buffer.from(sign(payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { a, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { a: string; exp: number };
    if (exp < Date.now() / 1000 || !/^0x[0-9a-f]{40}$/.test(a)) return null;
    return a as `0x${string}`;
  } catch {
    return null;
  }
}
