// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {SideInput} from "../src/Netting.sol";
import {GroupBuy} from "../src/GroupBuy.sol";
import {externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {console} from "forge-std/console.sol";

/// @dev FHE cost (HCU) of each call, measured alone, against the testnet defaults:
///      20,000,000 HCU per transaction and 5,000,000 HCU sequential depth.
abstract contract HCUBase is NettingBase {
    uint256 internal constant TX_CAP = 20_000_000;
    uint256 internal constant DEPTH_CAP = 5_000_000;

    function _within(string memory what, FhevmHCUMeter memory m) internal pure {
        console.log(what, m.transaction, m.maxHandle);
        assertLt(m.transaction, TX_CAP, string.concat(what, ": tx cap"));
        assertLt(m.maxHandle, DEPTH_CAP, string.concat(what, ": depth cap"));
    }

    function _clearLoop(uint256 k) internal returns (FhevmHCUMeter memory m) {
        address[] memory firms = firmList(k);
        uint64[] memory amts = new uint64[](k);
        for (uint256 i; i < k; ++i) {
            amts[i] = uint64(1_000 + i);
        }
        uint256[] memory ids = makeLoop(firms, amts);
        resetHCU();
        clear(ids);
        m = lastHCU();
    }
}

contract HCUNettingTest is HCUBase {
    function test_HCU_IssueAndAccept() public {
        address me = wal(ada, musa);
        address to = wal(musa, ada);
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(1_000e6, ada, me, address(netting));
        resetHCU();
        vm.prank(me);
        uint256 id = netting.issue(to, 0, h, s, p);
        _within("issue", lastHCU());
        (s, p) = encSide(musa, to, address(netting));
        resetHCU();
        vm.prank(to);
        netting.accept(id, s, p);
        _within("accept", lastHCU());
    }

    function test_HCU_Clear3() public {
        _within("clear k=3", _clearLoop(3));
    }

    function test_HCU_Clear8() public {
        _within("clear k=8", _clearLoop(8));
    }

    function test_HCU_Clear16() public {
        _within("clear k=16", _clearLoop(16));
    }

    function test_HCU_Share() public {
        uint256 id = issueActive(ada, musa, 1_000e6);
        resetHCU();
        vm.prank(wal(ada, musa));
        netting.share(id, outsider);
        _within("share", lastHCU());
    }
}

/// @dev The groups are as large as the limits allow (ACC-2), so these are the calls to watch.
contract HCUAccountTest is HCUBase {
    address[] internal firms;

    /// Every account of the group is open, so the last one is compared with 15 others.
    function _fill(uint256 n) internal {
        firms = firmList(n);
        for (uint256 i; i < n; ++i) {
            resetHCU();
            openAccount(firms[i]);
        }
    }

    function test_HCU_OpenLastInGroup() public {
        _fill(16);
        _within("openAccount, 16th of a group", lastHCU());
    }

    function test_HCU_DepositAndWithdraw() public {
        openAccount(ada);
        token.faucet(ada, 1_000);
        (externalEuint64 h, bytes memory p) = enc(1_000, address(token), ada);
        resetHCU();
        vm.prank(ada);
        token.confidentialTransferAndCall(address(netting), h, p, abi.encode(uint256(1)));
        _within("deposit", lastHCU());
        (h, p) = enc(400, address(netting), app(ada));
        address wallet = app(ada);
        resetHCU();
        vm.prank(wallet);
        netting.withdraw(h, p);
        _within("withdraw", lastHCU());
    }

    function _pay(string memory what, address debtor, address creditor) internal {
        deposit(debtor, 5_000);
        uint256 id = issueActive(creditor, debtor, 1_000);
        (externalEuint64 h, bytes memory p) = enc(400, address(netting), wal(debtor, creditor));
        (address me, uint256 from, uint256 to) = (wal(debtor, creditor), groupOf(debtor), groupOf(creditor));
        resetHCU();
        uint256 g = gasleft();
        vm.prank(me);
        netting.pay(id, from, to, h, p);
        console.log("gas", g - gasleft());
        _within(what, lastHCU());
        assertEq(balanceOf(creditor), 400);
        assertEq(balanceOf(debtor), 4_600);
    }

    function test_HCU_PayInAFullGroup() public {
        _fill(16);
        _pay("pay inside a group of 16", firms[0], firms[15]);
    }

    function test_HCU_PayBetweenFullGroups() public {
        _fill(32);
        _pay("pay between two groups of 16", firms[31], firms[0]);
    }
}

contract HCUGroupBuyTest is HCUBase {
    uint256 internal constant BATCH = 20;
    uint256 internal poolId;
    uint64 internal deadline;

    function _open() internal {
        GroupBuy.Tier[] memory t = new GroupBuy.Tier[](3);
        t[0] = GroupBuy.Tier({minQty: 100, unitPrice: 10e6});
        t[1] = GroupBuy.Tier({minQty: 500, unitPrice: 9e6});
        t[2] = GroupBuy.Tier({minQty: 1_000, unitPrice: 8e6});
        deadline = uint64(block.timestamp + 7 days);
        address me = app(supplier);
        (SideInput memory s, bytes memory p) = encSide(supplier, me, address(groupBuy));
        resetHCU();
        vm.prank(me);
        poolId = groupBuy.openPool(t, deadline, 30, s, p);
        _within("openPool", lastHCU());
    }

    function _join(address member, uint64 qty) internal returns (FhevmHCUMeter memory) {
        address me = wal(member, supplier);
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(qty, member, me, address(groupBuy));
        resetHCU();
        vm.prank(me);
        groupBuy.join(poolId, h, s, p);
        return lastHCU();
    }

    function test_HCU_JoinChangeCancel() public {
        _open();
        _within("join", _join(ada, 300));
        address me = wal(ada, supplier);
        (externalEuint64 h, bytes memory p) = encryptUint64(400, address(groupBuy), me);
        resetHCU();
        vm.prank(me);
        groupBuy.changeOrder(poolId, h, p);
        _within("changeOrder", lastHCU());
        resetHCU();
        vm.prank(me);
        groupBuy.cancelOrder(poolId);
        _within("cancelOrder", lastHCU());
    }

    function test_HCU_CloseFinalizeAndBatch() public {
        _open();
        address[] memory members = firmList(BATCH);
        for (uint256 i; i < BATCH; ++i) {
            _join(members[i], 60); // 1200 units -> tier 3
        }
        vm.warp(deadline + 1);
        resetHCU();
        groupBuy.close(poolId);
        _within("close (3 tiers)", lastHCU());

        (uint8 tier, bytes memory proof) = decryptPublicWithSignatures(groupBuy.tierHandleOf(poolId));
        assertEq(tier, 3);
        resetHCU();
        groupBuy.finalize(poolId, tier, proof);
        _within("finalize", lastHCU());

        resetHCU();
        uint256 g = gasleft();
        assertEq(groupBuy.invoiceBatch(poolId, BATCH), BATCH);
        console.log("gas", g - gasleft());
        _within("invoiceBatch n=20", lastHCU());
    }
}
