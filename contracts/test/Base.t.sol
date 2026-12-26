// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {EncryptedInput} from "@fhevm/forge/LibEncryptedInput.sol";
import {IACL} from "@fhevm/forge/interfaces/IACL.sol";
import {euint8, euint64, euint128, externalEuint64, externalEuint128} from "encrypted-types/EncryptedTypes.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {NettingToken} from "../src/NettingToken.sol";
import {Netting, Side, SideInput} from "../src/Netting.sol";
import {GroupBuy} from "../src/GroupBuy.sol";

/// @dev Shared setup and helpers. ACL checks read the real permission list, so a test fails if a
///      contract grants decrypt rights to the wrong account.
///
///      Tests name firms by their own wallet (ada, musa, ...). That wallet must never show up on an
///      invoice: `wal(ada, musa)` is the wallet ada uses with musa, and `app(ada)` the one that
///      opens her account. The site derives them from the firms' keys; a label is enough here.
abstract contract NettingBase is TestFhevm {
    uint256 internal constant N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141; // secp256k1

    NettingToken internal token;
    Netting internal netting;
    GroupBuy internal groupBuy;
    IACL internal acl;

    mapping(address => uint256) internal keyOf; // private keys of the firms' own wallets

    address internal ada = firm("ada");
    address internal musa = firm("musa");
    address internal chidi = firm("chidi");
    address internal bola = firm("bola");
    address internal supplier = firm("supplier");
    address internal outsider = firm("outsider");
    address internal clearer = makeAddr("clearer");

    uint64 internal constant DUE = 30 days;

    function setUp() public virtual override {
        super.setUp();
        vm.warp(1_767_225_600); // 2026-01-01
        token = new NettingToken("Netting Test Naira", "cNGN");
        netting = new Netting(IERC7984(address(token)));
        groupBuy = new GroupBuy(netting);
        netting.setIssuer(address(groupBuy));
        netting.setClearer(clearer, keccak256("clearer key"));
        acl = IACL(getCoprocessorConfig(address(netting)).ACLAddress);
    }

    // ---------------------------------------------------------------- firms

    function firm(string memory name) internal returns (address who) {
        uint256 pk;
        (who, pk) = makeAddrAndKey(name);
        keyOf[who] = pk;
    }

    function firmList(uint256 k) internal returns (address[] memory firms) {
        firms = new address[](k);
        for (uint256 i; i < k; ++i) {
            firms[i] = firm(string.concat("firm", vm.toString(i)));
        }
    }

    /// The label of the wallet `who` uses with `partner`: `decrypt` signs with it.
    function tag(address who, address partner) internal pure returns (string memory) {
        return string.concat(vm.toString(who), " with ", vm.toString(partner));
    }

    function wal(address who, address partner) internal returns (address) {
        return makeAddr(tag(who, partner));
    }

    /// The key of a firm's app wallet, with an even y so that x alone names the public key.
    function appKey(address who) internal returns (uint256 pk, bytes32 x) {
        pk = uint256(keccak256(abi.encode("app", who))) % N;
        (uint256 px, uint256 py) = (vm.createWallet(pk).publicKeyX, vm.createWallet(pk).publicKeyY);
        if (py % 2 == 1) pk = N - pk;
        x = bytes32(px);
    }

    function app(address who) internal returns (address) {
        (uint256 pk,) = appKey(who);
        return vm.addr(pk);
    }

    function numberOf(address who) internal pure returns (uint128) {
        return uint128(uint256(keccak256(abi.encode("number", who))));
    }

    // ---------------------------------------------------------------- ACL

    function canDecrypt(euint64 h, address who) internal view returns (bool) {
        return acl.persistAllowed(euint64.unwrap(h), who);
    }

    function canDecrypt(euint8 h, address who) internal view returns (bool) {
        return acl.persistAllowed(euint8.unwrap(h), who);
    }

    function canDecrypt(euint128 h, address who) internal view returns (bool) {
        return acl.persistAllowed(euint128.unwrap(h), who);
    }

    // ---------------------------------------------------------------- invoices

    function enc(uint64 v, address target, address user) internal returns (externalEuint64 h, bytes memory p) {
        (h, p) = encryptUint64(v, target, user);
    }

    function sideInput(address who, address wallet, externalEuint128 number) internal pure returns (SideInput memory) {
        return SideInput({
            clears: true,
            code: bytes11(keccak256(abi.encode("code", who, wallet))),
            codeKey: keccak256(abi.encode("codeKey", who, wallet)),
            number: number
        });
    }

    /// `who` takes a side from `wallet` in `target`, with its own secret number.
    function encSide(address who, address wallet, address target)
        internal
        returns (SideInput memory s, bytes memory p)
    {
        externalEuint128 h;
        (h, p) = encryptUint128(numberOf(who), target, wallet);
        s = sideInput(who, wallet, h);
    }

    /// The same with an amount, both under one proof, as the browser sends them.
    function encAmountSide(uint64 v, address who, address wallet, address target)
        internal
        returns (externalEuint64 h, SideInput memory s, bytes memory p)
    {
        EncryptedInput memory e = encryptValues(tvUint64(v), tvUint128(numberOf(who)), target, wallet);
        h = e.externalEuint64At(0);
        s = sideInput(who, wallet, e.externalEuint128At(1));
        p = e.inputProof();
    }

    /// Creditor issues, debtor accepts.
    function issueActive(address creditor, address debtor, uint64 amount) internal returns (uint256 id) {
        id = issueProposed(creditor, debtor, amount);
        accept(id, debtor, wal(debtor, creditor));
    }

    function issueProposed(address creditor, address debtor, uint64 amount) internal returns (uint256 id) {
        address me = wal(creditor, debtor);
        address to = wal(debtor, creditor);
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(amount, creditor, me, address(netting));
        vm.prank(me);
        id = netting.issue(to, uint64(block.timestamp) + DUE, h, s, p);
    }

    /// `who` accepts from `wallet`.
    function accept(uint256 id, address who, address wallet) internal {
        (SideInput memory s, bytes memory p) = encSide(who, wallet, address(netting));
        vm.prank(wallet);
        netting.accept(id, s, p);
    }

    function outstandingOf(uint256 id) internal view returns (euint64) {
        return netting.invoiceOf(id).outstanding;
    }

    function outstanding(uint256 id) internal returns (uint64) {
        return plaintextOf(netting.invoiceOf(id).outstanding);
    }

    function original(uint256 id) internal returns (uint64) {
        return plaintextOf(netting.invoiceOf(id).original);
    }

    function statusOf(uint256 id) internal view returns (Netting.Status) {
        return netting.invoiceOf(id).status;
    }

    // ---------------------------------------------------------------- clearing

    function ids1(uint256 a) internal pure returns (uint256[] memory r) {
        r = new uint256[](1);
        r[0] = a;
    }

    function ids2(uint256 a, uint256 b) internal pure returns (uint256[] memory r) {
        r = new uint256[](2);
        (r[0], r[1]) = (a, b);
    }

    function ids3(uint256 a, uint256 b, uint256 c) internal pure returns (uint256[] memory r) {
        r = new uint256[](3);
        (r[0], r[1], r[2]) = (a, b, c);
    }

    function clear(uint256[] memory ids) internal returns (uint256) {
        vm.prank(clearer);
        return netting.clear(ids);
    }

    function setClearing(address wallet, uint256 id, bool on) internal {
        vm.prank(wallet);
        netting.setClearing(ids1(id), on);
    }

    /// k firms, firm(i) owes firm(i + 1); returns invoice ids in loop order.
    function makeLoop(address[] memory firms, uint64[] memory amounts) internal returns (uint256[] memory ids) {
        uint256 k = firms.length;
        ids = new uint256[](k);
        for (uint256 i; i < k; ++i) {
            ids[i] = issueActive(firms[(i + 1) % k], firms[i], amounts[i]);
        }
    }

    // ---------------------------------------------------------------- accounts

    /// The firm's own wallet signs the opening message; its app wallet sends the transaction.
    function openAccount(address who) internal returns (uint256 id) {
        id = openAccountWith(who, numberOf(who));
    }

    function openAccountWith(address who, uint128 number) internal returns (uint256 id) {
        (, bytes32 x) = appKey(who);
        address wallet = app(who);
        bytes memory sig = signOpening(who, wallet);
        (externalEuint128 h, bytes memory p) = encryptUint128(number, address(netting), wallet);
        vm.prank(wallet);
        id = netting.openAccount(who, x, h, p, sig);
    }

    function signOpening(address who, address wallet) internal view returns (bytes memory) {
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(bytes(netting.openingMessage(wallet)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keyOf[who], digest);
        return abi.encodePacked(r, s, v);
    }

    /// Puts `amount` into the firm's account, from tokens its own wallet holds.
    function deposit(address who, uint64 amount) internal {
        token.faucet(who, amount);
        (externalEuint64 h, bytes memory p) = enc(amount, address(token), who);
        bytes memory to = abi.encode(netting.accountIdOf(who));
        vm.prank(who);
        token.confidentialTransferAndCall(address(netting), h, p, to);
    }

    /// An account with money in it.
    function fund(address who, uint64 amount) internal returns (uint256 id) {
        id = openAccount(who);
        deposit(who, amount);
    }

    function balanceOf(address who) internal returns (uint64) {
        return plaintextOf(netting.accountOf(netting.accountIdOf(who)).balance);
    }

    function groupOf(address who) internal view returns (uint256) {
        return (netting.accountIdOf(who) - 1) / netting.GROUP();
    }

    function tokensOf(address who) internal returns (uint64) {
        euint64 h = token.confidentialBalanceOf(who);
        if (euint64.unwrap(h) == bytes32(0)) return 0;
        return plaintextOf(h);
    }

    /// The debtor pays from the wallet it uses with the creditor.
    function pay(address debtor, address creditor, uint256 id, uint64 amount) internal {
        address me = wal(debtor, creditor);
        (externalEuint64 h, bytes memory p) = enc(amount, address(netting), me);
        (uint256 from, uint256 to) = (groupOf(debtor), groupOf(creditor));
        vm.prank(me);
        netting.pay(id, from, to, h, p);
    }
}
