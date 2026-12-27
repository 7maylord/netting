import assert from "node:assert/strict";
import { test } from "node:test";
import { recoverAddress, size, zeroHash } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { keysFrom, openCode, partnership, publicKeyOf, SECRET_MESSAGE, sealCode } from "./keys.ts";

const firm = async () => keysFrom(await privateKeyToAccount(generatePrivateKey()).signMessage({ message: SECRET_MESSAGE }));
const addressOf = (key) => privateKeyToAccount(key).address;
const pairKey = (me, partner, n, use = "invoice") => partnership(me, partner)(use, n).key;
const pairWallet = (me, partner, n, use = "invoice") => partnership(me, partner)(use, n).theirs;
const [ada, bayo, chidi] = await Promise.all([firm(), firm(), firm()]);

test("the text that every firm's wallets come from never changes", () => {
  // Another text gives another signature: every firm would lose its account and all its invoices.
  assert.equal(SECRET_MESSAGE, "Unlock my private Netting account.\n\nSign this only on the Netting site. Whoever has this signature can read and pay my invoices.");
  const sig = `0x${"11".repeat(32)}${"22".repeat(32)}1b`;
  assert.deepEqual(keysFrom(sig), {
    privateKey: "0x21dd02e08cd9418baac277364b276d2841000cf237186f555e71dfb739a0126c",
    address: "0x0ea1E3A00a53519CB07E235DD626606802E49650",
    publicKey: "0xcf90fb736c5b5aca3e9ba2e42ef9b1d9abd0bd35f30cbca00b189310c44ca28c",
    number: 136613215392766974746650919697880178990n,
    code: "0x8ef1eac11fd31021262757",
  });
});

test("one signature always gives the same keys, however the wallet writes its last byte", () => {
  const rs = "ab".repeat(64);
  assert.deepEqual(keysFrom(`0x${rs}1b`), keysFrom(`0x${rs}00`));
  assert.notEqual(keysFrom(`0x${rs}1b`).address, keysFrom(`0x${"cd".repeat(64)}1b`).address);
});

test("a wallet that does not sign with one plain key is refused, or the firm could never sign in again", () => {
  assert.throws(() => keysFrom("0x1234"), /cannot be used/);
  assert.throws(() => keysFrom(`0x${"ab".repeat(96)}`), /cannot be used/);
});

test("the contract can check the public key: it has an even y, and belongs to the app wallet", async () => {
  for (const f of [ada, bayo, chidi]) {
    assert.equal(size(f.publicKey), 32);
    assert.equal(addressOf(f.privateKey), f.address);
    // the same trick as in openAccount: ecrecover(0, 27, key, key)
    assert.equal(await recoverAddress({ hash: zeroHash, signature: { r: f.publicKey, s: f.publicKey, yParity: 0 } }), f.address);
  }
});

test("both partners work out the same two wallets, and only the owner of each has its key", () => {
  for (const [n, use] of [[0, "invoice"], [1, "pool"], [7, "view"]]) {
    assert.equal(pairWallet(ada, bayo.publicKey, n, use), addressOf(pairKey(bayo, ada.publicKey, n, use)));
    assert.equal(pairWallet(bayo, ada.publicKey, n, use), addressOf(pairKey(ada, bayo.publicKey, n, use)));
    assert.notEqual(pairKey(ada, bayo.publicKey, n, use), pairKey(bayo, ada.publicKey, n, use));
  }
});

test("every partner, every use and every number gives another wallet", () => {
  const seen = [ada, bayo, chidi].flatMap((a) => [ada, bayo, chidi].filter((b) => b !== a).flatMap((b) => ["invoice", "pool", "view"].flatMap((use) => [0, 1].map((n) => addressOf(pairKey(a, b.publicKey, n, use))))));
  assert.equal(new Set(seen).size, 36);
  assert.ok(!seen.includes(ada.address), "the wallet with the account is never a partner wallet");
});

test("only the clearer opens a code, and every sealing of it looks different", () => {
  const bot = generatePrivateKey();
  const wallet = addressOf(pairKey(ada, bayo.publicKey, 0));
  const one = sealCode(ada.code, publicKeyOf(bot), wallet);
  const two = sealCode(ada.code, publicKeyOf(bot), wallet);
  assert.equal(size(one.code), 11);
  assert.equal(openCode(bot, wallet, one), ada.code);
  assert.equal(openCode(bot, wallet, two), ada.code);
  assert.notEqual(one.code, two.code);
  assert.notEqual(one.codeKey, two.codeKey);
  assert.notEqual(openCode(generatePrivateKey(), wallet, one), ada.code);
});

test("a code copied to another wallet opens to nonsense, so the clearer cannot be used to link a firm's wallets", () => {
  const bot = generatePrivateKey();
  const sealed = sealCode(ada.code, publicKeyOf(bot), addressOf(pairKey(ada, bayo.publicKey, 0)));
  assert.notEqual(openCode(bot, chidi.address, sealed), ada.code);
});

test("a code key that is no point on the curve is skipped: anyone can send one", () => {
  const bot = generatePrivateKey();
  assert.equal(openCode(bot, ada.address, { code: `0x${"00".repeat(11)}`, codeKey: `0x${"ff".repeat(32)}` }), null);
  assert.equal(openCode(bot, ada.address, { code: `0x${"00".repeat(11)}`, codeKey: zeroHash }), null);
});
