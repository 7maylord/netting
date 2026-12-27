/**
 * The wallets a firm uses, all made from one signature of its own wallet.
 *
 * - The app wallet holds the firm's account. It is public that it belongs to the firm.
 * - A partner wallet is used with one trading partner, for one thing. Both partners can work out both
 *   addresses from public keys (Diffie-Hellman), but only its owner has the key, and nobody else can tie
 *   it to a firm. `n` picks a new one: 0 is the first wallet two firms use for that, 1 the next.
 * - The secret number and the code stand for the firm on its invoices: the number under FHE, the code
 *   sealed so that only the clearer can open it.
 *
 * Never show a partner wallet's private key: a partner could work out the app wallet's key from it.
 */
import { secp256k1 } from "@noble/curves/secp256k1";
import { concat, encodePacked, hexToBigInt, keccak256, numberToHex, size, slice, stringToHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAddress, publicKeyToAddress } from "viem/accounts";

export type Keys = {
  privateKey: Hex; // of the app wallet
  address: Address; // the app wallet
  publicKey: Hex; // its x coordinate; y is even
  number: bigint; // the firm's secret number, 128 bits
  code: Hex; // 11 bytes
};
export type SealedCode = { code: Hex; codeKey: Hex };

/**
 * What a partner wallet is for: private invoices, group buys, or to see an invoice that a partner shared.
 * The supplier's name is public in a group buy, so a wallet from there on a private invoice would show who
 * is on that one. Each use has wallets of its own, so that this cannot happen, whatever two firms do at once.
 */
export const USES = ["invoice", "pool", "view"] as const;
export type Use = (typeof USES)[number];

/** What the firm's wallet signs. Every wallet of every firm comes from this text: never change it. */
export const SECRET_MESSAGE =
  "Unlock my private Netting account.\n\nSign this only on the Netting site. Whoever has this signature can read and pay my invoices.";

const { ProjectivePoint: Point, CURVE } = secp256k1;
const hash = (label: string, ...parts: Hex[]) => keccak256(concat([stringToHex(`netting:${label}`), ...parts]));
const scalar = (h: Hex) => hexToBigInt(h) % CURVE.n;
const point = (x: Hex) => Point.fromHex(`02${x.slice(2)}`);
const xOf = (p: InstanceType<typeof Point>) => numberToHex(p.toAffine().x, { size: 32 });
/** Diffie-Hellman: the same for (a, B) and (b, A). */
const shared = (privateKey: Hex, publicKey: Hex) => xOf(point(publicKey).multiply(hexToBigInt(privateKey)));

export const publicKeyOf = (privateKey: Hex) => xOf(Point.BASE.multiply(hexToBigInt(privateKey)));

export function keysFrom(signature: Hex): Keys {
  // Smart accounts and passkeys can sign the same text in many ways, so the keys would change.
  if (size(signature) !== 65) throw new Error("This wallet cannot be used here: it does not sign with one plain key. Sign in with your email or another wallet.");
  // Without the last byte: wallets write it as 0/1 or as 27/28.
  const seed = keccak256(slice(signature, 0, 64));
  const x = scalar(hash("key", seed));
  const even = Point.BASE.multiply(x).toAffine().y % 2n === 0n;
  const privateKey = numberToHex(even ? x : CURVE.n - x, { size: 32 });
  const number = hexToBigInt(slice(hash("number", seed), 0, 16));
  return {
    privateKey,
    address: privateKeyToAddress(privateKey),
    publicKey: publicKeyOf(privateKey),
    number,
    code: slice(hash("code", numberToHex(number, { size: 16 })), 0, 11),
  };
}

/** The wallets that `me` and the firm with the public key `partner` use with each other for one thing: my key, both addresses. */
export function partnership(me: Keys, partner: Hex) {
  const secret = shared(me.privateKey, partner);
  const tweak = (owner: Hex, use: Use, n: number) => scalar(hash(`pair:${use}`, secret, owner, numberToHex(n, { size: 32 })));
  const make = (use: Use, n: number) => {
    const key = numberToHex((hexToBigInt(me.privateKey) + tweak(me.publicKey, use, n)) % CURVE.n, { size: 32 });
    return { key, mine: privateKeyToAddress(key), theirs: publicKeyToAddress(`0x${point(partner).add(Point.BASE.multiply(tweak(partner, use, n))).toHex(false)}`) };
  };
  const made: Record<string, ReturnType<typeof make>> = {}; // slow to make, and asked for at every refresh
  return (use: Use, n: number) => (made[`${use} ${n}`] ??= make(use, n));
}

/** Hides a code (or opens it). Tied to the wallet, so a copy on another wallet opens to nonsense. */
const mask = (code: Hex, secret: Hex, wallet: Address) =>
  numberToHex(hexToBigInt(code) ^ hexToBigInt(slice(hash("seal", secret, encodePacked(["address"], [wallet])), 0, 11)), { size: 11 });

export function sealCode(code: Hex, clearerKey: Hex, wallet: Address): SealedCode {
  const once = generatePrivateKey();
  return { code: mask(code, shared(once, clearerKey), wallet), codeKey: publicKeyOf(once) };
}

/** For the clearer. Null if the key is no point on the curve: anyone can send one. */
export function openCode(clearerPrivateKey: Hex, wallet: Address, sealed: SealedCode): Hex | null {
  try {
    return mask(sealed.code, shared(clearerPrivateKey, sealed.codeKey), wallet);
  } catch {
    return null;
  }
}
