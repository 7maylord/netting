// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {IACL} from "@fhevm/forge/interfaces/IACL.sol";
import {euint8, euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {NettingToken} from "../src/NettingToken.sol";
import {Netting} from "../src/Netting.sol";
import {GroupBuy} from "../src/GroupBuy.sol";

/// @dev Shared setup and helpers. ACL checks read the real permission list, so a test fails if a
///      contract grants decrypt rights to the wrong account.
abstract contract NettingBase is TestFhevm {
    NettingToken internal token;
    Netting internal netting;
    GroupBuy internal groupBuy;
    IACL internal acl;

    address internal ada = makeAddr("ada");
    address internal musa = makeAddr("musa");
    address internal chidi = makeAddr("chidi");
    address internal bola = makeAddr("bola");
    address internal outsider = makeAddr("outsider");
    address internal clearer = makeAddr("clearer");
    address internal supplier = makeAddr("supplier");

    uint64 internal constant DUE = 30 days;

    function setUp() public virtual override {
        super.setUp();
        vm.warp(1_767_225_600); // 2026-01-01
        token = new NettingToken("Netting Test Naira", "cNGN");
        netting = new Netting(IERC7984(address(token)));
        groupBuy = new GroupBuy(netting);
        netting.setIssuer(address(groupBuy));
        acl = IACL(getCoprocessorConfig(address(netting)).ACLAddress);
    }

    // ---------------------------------------------------------------- ACL

    function canDecrypt(euint64 h, address who) internal view returns (bool) {
        return acl.persistAllowed(euint64.unwrap(h), who);
    }

    function canDecrypt(euint8 h, address who) internal view returns (bool) {
        return acl.persistAllowed(euint8.unwrap(h), who);
    }

    // ---------------------------------------------------------------- invoices

    function enc(uint64 v, address target, address user) internal returns (externalEuint64 h, bytes memory p) {
        (h, p) = encryptUint64(v, target, user);
    }

    /// Creditor issues, debtor accepts.
    function issueActive(address creditor, address debtor, uint64 amount) internal returns (uint256 id) {
        id = issueProposed(creditor, debtor, amount);
        vm.prank(debtor);
        netting.accept(id);
    }

    function issueProposed(address creditor, address debtor, uint64 amount) internal returns (uint256 id) {
        (externalEuint64 h, bytes memory p) = enc(amount, address(netting), creditor);
        vm.prank(creditor);
        id = netting.issue(debtor, h, p, uint64(block.timestamp) + DUE);
    }

    function outstanding(uint256 id) internal returns (uint64) {
        return plaintextOf(netting.outstandingOf(id));
    }

    function original(uint256 id) internal returns (uint64) {
        return plaintextOf(netting.originalOf(id));
    }

    function cleared(address firm) internal returns (uint64) {
        euint64 h = netting.clearedTotalOf(firm);
        if (euint64.unwrap(h) == bytes32(0)) return 0;
        return plaintextOf(h);
    }

    /// The firm accepts every named firm in these tests as a clearing peer.
    function consent(address firm) internal {
        address[] memory peers = new address[](6);
        (peers[0], peers[1], peers[2], peers[3], peers[4], peers[5]) = (ada, musa, chidi, bola, supplier, outsider);
        vm.prank(firm);
        netting.setClearingPeers(peers, true);
    }

    /// Every firm in `firms` accepts every other one as a clearing peer.
    function consentAll(address[] memory firms) internal {
        for (uint256 i; i < firms.length; ++i) {
            vm.prank(firms[i]);
            netting.setClearingPeers(firms, true);
        }
    }

    function one(address a) internal pure returns (address[] memory r) {
        r = new address[](1);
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

    /// k firms, firm(i) owes firm(i + 1); returns invoice ids in loop order.
    function makeLoop(address[] memory firms, uint64[] memory amounts) internal returns (uint256[] memory ids) {
        uint256 k = firms.length;
        ids = new uint256[](k);
        for (uint256 i; i < k; ++i) {
            ids[i] = issueActive(firms[(i + 1) % k], firms[i], amounts[i]);
        }
    }

    function firmList(uint256 k) internal pure returns (address[] memory firms) {
        firms = new address[](k);
        for (uint256 i; i < k; ++i) {
            firms[i] = address(uint160(0xF1000 + i));
        }
    }

    // ---------------------------------------------------------------- token

    function balanceOf(address who) internal returns (uint64) {
        euint64 h = token.confidentialBalanceOf(who);
        if (euint64.unwrap(h) == bytes32(0)) return 0;
        return plaintextOf(h);
    }

    function fund(address who, uint64 amount) internal {
        token.faucet(who, amount);
        vm.prank(who);
        token.setOperator(address(netting), type(uint48).max);
    }

    function pay(address debtor, uint256 id, uint64 amount) internal returns (euint64 moved) {
        (externalEuint64 h, bytes memory p) = enc(amount, address(netting), debtor);
        vm.prank(debtor);
        moved = netting.pay(id, h, p);
    }
}
