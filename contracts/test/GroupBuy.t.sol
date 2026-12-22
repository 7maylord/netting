// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting} from "../src/Netting.sol";
import {GroupBuy} from "../src/GroupBuy.sol";
import {euint8, euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";

/// @dev GB-1 to GB-5, and the hand-off from a pool to Netting invoices.
contract GroupBuyTest is NettingBase {
    uint64 internal deadline;
    uint256 internal poolId;

    function setUp() public override {
        super.setUp();
        deadline = uint64(block.timestamp + 7 days);
        poolId = _open3();
    }

    // ---------------------------------------------------------------- helpers

    function _tiers3() internal pure returns (GroupBuy.Tier[] memory t) {
        t = new GroupBuy.Tier[](3);
        t[0] = GroupBuy.Tier({minQty: 100, unitPrice: 10e6});
        t[1] = GroupBuy.Tier({minQty: 500, unitPrice: 9e6});
        t[2] = GroupBuy.Tier({minQty: 1_000, unitPrice: 8e6});
    }

    function _open3() internal returns (uint256 id) {
        vm.prank(supplier);
        id = groupBuy.openPool(_tiers3(), deadline, 30);
    }

    function _join(address member, uint64 qty) internal {
        (externalEuint64 h, bytes memory p) = encryptUint64(qty, address(groupBuy), member);
        vm.prank(member);
        groupBuy.join(poolId, h, p);
    }

    function _change(address member, uint64 qty) internal {
        (externalEuint64 h, bytes memory p) = encryptUint64(qty, address(groupBuy), member);
        vm.prank(member);
        groupBuy.changeOrder(poolId, h, p);
    }

    function _state() internal view returns (GroupBuy.PoolState s) {
        (,,,,, s,,) = groupBuy.poolOf(poolId);
    }

    function _tierReached() internal view returns (uint8 t) {
        (,,,, t,,,) = groupBuy.poolOf(poolId);
    }

    /// close + public decryption + finalize, as the relayer and anyone would do it.
    function _closeAndFinalize() internal returns (uint8 tier) {
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        bytes memory proof;
        (tier, proof) = decryptPublicWithSignatures(groupBuy.tierHandleOf(poolId));
        groupBuy.finalize(poolId, tier, proof);
    }

    // ---------------------------------------------------------------- GB-1 open

    function test_Open_StoresTerms() public view {
        (
            address s,
            uint64 d,
            uint64 credit,
            uint8 count,
            uint8 reached,
            GroupBuy.PoolState st,
            uint32 members,
            uint256 next
        ) = groupBuy.poolOf(poolId);
        assertEq(s, supplier);
        assertEq(d, deadline);
        assertEq(credit, 30);
        assertEq(count, 3);
        assertEq(reached, 0);
        assertEq(uint8(st), uint8(GroupBuy.PoolState.Open));
        assertEq(members, 0);
        assertEq(next, 0);
        assertEq(groupBuy.tierOf(poolId, 1).minQty, 500);
        assertEq(groupBuy.tierOf(poolId, 2).unitPrice, 8e6);
        assertEq(groupBuy.poolCount(), 1);
    }

    function test_Open_OneTier() public {
        GroupBuy.Tier[] memory t = new GroupBuy.Tier[](1);
        t[0] = GroupBuy.Tier({minQty: 1, unitPrice: 1});
        vm.prank(supplier);
        assertEq(groupBuy.openPool(t, deadline, 0), 2);
    }

    function test_Open_RevertsOnNoTiers() public {
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(new GroupBuy.Tier[](0), deadline, 30);
    }

    function test_Open_RevertsOnFourTiers() public {
        GroupBuy.Tier[] memory t = new GroupBuy.Tier[](4);
        for (uint256 i; i < 4; ++i) {
            t[i] = GroupBuy.Tier({minQty: uint64(100 * (i + 1)), unitPrice: 1});
        }
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(t, deadline, 30);
    }

    function test_Open_RevertsOnTiersNotRising() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[2].minQty = 500; // equal to tier 2
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(t, deadline, 30);
    }

    /// L-1 regression. If a higher tier could cost more per unit, the supplier could join from a
    /// second address to push the pool total over it, and bill every member at the dearer price.
    function test_Open_RevertsOnPriceNotFalling() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[1].unitPrice = t[0].unitPrice; // equal
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(t, deadline, 30);
        t = _tiers3();
        t[2].unitPrice = 1e12; // dearer than tier 2
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(t, deadline, 30);
    }

    function test_Open_RevertsOnZeroQtyOrPrice() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[0].minQty = 0;
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(t, deadline, 30);
        t = _tiers3();
        t[1].unitPrice = 0;
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(t, deadline, 30);
    }

    function test_Open_RevertsOnPriceAboveCap() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[0].unitPrice = groupBuy.MAX_UNIT_PRICE() + 1;
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadTiers.selector);
        groupBuy.openPool(t, deadline, 30);
    }

    function test_Open_RevertsOnPastDeadline() public {
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadDeadline.selector);
        groupBuy.openPool(_tiers3(), uint64(block.timestamp), 30);
    }

    function test_Open_RevertsOnLongCredit() public {
        vm.prank(supplier);
        vm.expectRevert(GroupBuy.BadCreditDays.selector);
        groupBuy.openPool(_tiers3(), deadline, 366);
    }

    function test_Constructor_RevertsOnZeroNetting() public {
        vm.expectRevert(GroupBuy.ZeroAddress.selector);
        new GroupBuy(Netting(address(0)));
    }

    // ---------------------------------------------------------------- GB-2 orders

    function test_Join_StoresOrderAndTotal() public {
        _join(ada, 300);
        _join(musa, 250);
        assertEq(plaintextOf(groupBuy.orderOf(poolId, ada)), 300);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 550);
        assertEq(groupBuy.membersOf(poolId).length, 2);
        assertEq(uint8(groupBuy.memberState(poolId, ada)), uint8(GroupBuy.MemberState.Active));
        (,,,,,, uint32 members,) = groupBuy.poolOf(poolId);
        assertEq(members, 2);
    }

    function test_Join_RevertsTwice() public {
        _join(ada, 300);
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), ada);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.AlreadyMember.selector, poolId, ada));
        groupBuy.join(poolId, h, p);
    }

    function test_Join_SupplierCannotJoin() public {
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), supplier);
        vm.prank(supplier);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.SupplierCannotJoin.selector, poolId));
        groupBuy.join(poolId, h, p);
    }

    function test_Join_RevertsAfterDeadline() public {
        vm.warp(deadline + 1);
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), ada);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.DeadlinePassed.selector, poolId));
        groupBuy.join(poolId, h, p);
    }

    function test_Join_AtDeadlineStillOpen() public {
        vm.warp(deadline);
        _join(ada, 10);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 10);
    }

    function test_Join_UnknownPool() public {
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), ada);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.UnknownPool.selector, 9));
        groupBuy.join(9, h, p);
    }

    function test_Join_OrderCappedAtMax() public {
        _join(ada, type(uint64).max);
        assertEq(plaintextOf(groupBuy.orderOf(poolId, ada)), groupBuy.MAX_ORDER());
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), groupBuy.MAX_ORDER());
    }

    function test_Change_UpdatesOrderAndTotal() public {
        _join(ada, 300);
        _join(musa, 250);
        _change(ada, 100);
        assertEq(plaintextOf(groupBuy.orderOf(poolId, ada)), 100);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 350);
        _change(ada, 900);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 1_150);
    }

    function test_Change_OnlyMember() public {
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), ada);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.NotMember.selector, poolId, ada));
        groupBuy.changeOrder(poolId, h, p);
    }

    function test_Change_RevertsAfterDeadline() public {
        _join(ada, 300);
        vm.warp(deadline + 1);
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), ada);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.DeadlinePassed.selector, poolId));
        groupBuy.changeOrder(poolId, h, p);
    }

    function test_Cancel_RemovesOrderFromTotal() public {
        _join(ada, 300);
        _join(musa, 250);
        vm.expectEmit(true, true, false, false);
        emit GroupBuy.OrderCancelled(poolId, ada);
        vm.prank(ada);
        groupBuy.cancelOrder(poolId);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 250);
        assertEq(uint8(groupBuy.memberState(poolId, ada)), uint8(GroupBuy.MemberState.Cancelled));
        (,,,,,, uint32 members,) = groupBuy.poolOf(poolId);
        assertEq(members, 1);
    }

    function test_Cancel_OnlyActiveMember() public {
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.NotMember.selector, poolId, ada));
        groupBuy.cancelOrder(poolId);
        _join(ada, 1);
        vm.prank(ada);
        groupBuy.cancelOrder(poolId);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.NotMember.selector, poolId, ada));
        groupBuy.cancelOrder(poolId);
    }

    function test_Cancel_ThenRejoinDoesNotDuplicate() public {
        _join(ada, 300);
        vm.prank(ada);
        groupBuy.cancelOrder(poolId);
        _join(ada, 120);
        assertEq(groupBuy.membersOf(poolId).length, 1);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 120);
    }

    // ---------------------------------------------------------------- GB-3 close and tier

    function test_Close_RevertsBeforeDeadline() public {
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.DeadlineNotReached.selector, poolId));
        groupBuy.close(poolId);
    }

    function test_Close_RevertsTwice() public {
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.BadState.selector, poolId, GroupBuy.PoolState.Closing));
        groupBuy.close(poolId);
    }

    function test_Close_MakesOnlyTierPublic() public {
        _join(ada, 300);
        _join(musa, 250);
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        euint8 t = groupBuy.tierHandleOf(poolId);
        assertTrue(acl.isAllowedForDecryption(euint8.unwrap(t)));
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(groupBuy.totalOf(poolId))));
        assertEq(decryptPublic(t), 2); // 550 >= 500
        assertEq(uint8(_state()), uint8(GroupBuy.PoolState.Closing));
    }

    function test_Tier_BelowMinimumIsZero() public {
        _join(ada, 99);
        assertEq(_closeAndFinalize(), 0);
        assertEq(uint8(_state()), uint8(GroupBuy.PoolState.Failed));
    }

    function test_Tier_ExactBoundaries() public {
        _join(ada, 100);
        assertEq(_closeAndFinalize(), 1);
    }

    function test_Tier_Top() public {
        _join(ada, 600);
        _join(musa, 400);
        assertEq(_closeAndFinalize(), 3);
        assertEq(_tierReached(), 3);
        assertEq(uint8(_state()), uint8(GroupBuy.PoolState.Succeeded));
    }

    function test_Tier_EmptyPoolFails() public {
        assertEq(_closeAndFinalize(), 0);
        assertEq(uint8(_state()), uint8(GroupBuy.PoolState.Failed));
    }

    function test_Tier_CancelDropsBelowTier() public {
        _join(ada, 300);
        _join(musa, 250);
        vm.prank(musa);
        groupBuy.cancelOrder(poolId);
        assertEq(_closeAndFinalize(), 1);
    }

    // ---------------------------------------------------------------- finalize

    function test_Finalize_RevertsReplay() public {
        _join(ada, 600);
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        (uint8 tier, bytes memory proof) = decryptPublicWithSignatures(groupBuy.tierHandleOf(poolId));
        groupBuy.finalize(poolId, tier, proof);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.BadState.selector, poolId, GroupBuy.PoolState.Succeeded));
        groupBuy.finalize(poolId, tier, proof);
    }

    function test_Finalize_RevertsOnWrongTier() public {
        _join(ada, 600); // tier 2
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        (uint8 tier, bytes memory proof) = decryptPublicWithSignatures(groupBuy.tierHandleOf(poolId));
        assertEq(tier, 2);
        vm.expectRevert();
        groupBuy.finalize(poolId, 3, proof); // proof is for 2
        vm.expectRevert();
        groupBuy.finalize(poolId, 0, proof);
    }

    function test_Finalize_RevertsOnEmptyProof() public {
        _join(ada, 600);
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        vm.expectRevert();
        groupBuy.finalize(poolId, 2, "");
    }

    function test_Finalize_RevertsBeforeClose() public {
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.BadState.selector, poolId, GroupBuy.PoolState.Open));
        groupBuy.finalize(poolId, 1, "");
    }

    function test_Finalize_ProofFromOtherPoolRejected() public {
        _join(ada, 600);
        vm.prank(supplier);
        uint256 other = groupBuy.openPool(_tiers3(), deadline, 30);
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        groupBuy.close(other);
        (uint8 tier, bytes memory proof) = decryptPublicWithSignatures(groupBuy.tierHandleOf(poolId));
        vm.expectRevert();
        groupBuy.finalize(other, tier, proof);
    }

    // ---------------------------------------------------------------- GB-4, GB-5 invoices

    function test_Invoice_FullFlow() public {
        _join(ada, 300);
        _join(musa, 250);
        _join(chidi, 450);
        assertEq(_closeAndFinalize(), 3); // 1000 units -> 8e6 each

        // GB-5: no supplier access before invoicing.
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, ada), supplier));

        uint256 issued = groupBuy.invoiceBatch(poolId, 10);
        assertEq(issued, 3);
        address[3] memory members = [ada, musa, chidi];
        uint64[3] memory qty = [uint64(300), 250, 450];
        uint64 due = deadline + 30 days;
        for (uint256 i; i < 3; ++i) {
            uint256 id = groupBuy.invoiceOf(poolId, members[i]);
            (address cr, address db, uint64 d, Netting.Status st, uint32 pid) = netting.invoiceOf(id);
            assertEq(cr, supplier);
            assertEq(db, members[i]);
            assertEq(d, due);
            assertEq(uint8(st), uint8(Netting.Status.Active));
            assertEq(pid, poolId);
            assertEq(outstanding(id), qty[i] * 8e6);
            assertTrue(canDecrypt(netting.outstandingOf(id), supplier));
            assertTrue(canDecrypt(netting.outstandingOf(id), members[i]));
            assertTrue(canDecrypt(groupBuy.orderOf(poolId, members[i]), supplier));
        }
        // Members cannot read each other's invoices or orders.
        assertFalse(canDecrypt(netting.outstandingOf(groupBuy.invoiceOf(poolId, ada)), musa));
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, ada), musa));
    }

    function test_Invoice_Batches() public {
        address[] memory members = firmList(5);
        for (uint256 i; i < 5; ++i) {
            _join(members[i], 200);
        }
        _closeAndFinalize(); // 1000 -> tier 3
        assertEq(groupBuy.invoiceBatch(poolId, 2), 2);
        (,,,,,,, uint256 next) = groupBuy.poolOf(poolId);
        assertEq(next, 2);
        assertEq(groupBuy.invoiceBatch(poolId, 2), 2);
        assertEq(groupBuy.invoiceBatch(poolId, 2), 1);
        assertEq(groupBuy.invoiceBatch(poolId, 2), 0); // nothing left
        assertEq(netting.invoiceCount(), 5);
    }

    function test_Invoice_SkipsCancelled() public {
        _join(ada, 600);
        _join(musa, 300);
        _join(chidi, 200);
        vm.prank(musa);
        groupBuy.cancelOrder(poolId);
        _closeAndFinalize(); // 800 -> tier 2
        assertEq(groupBuy.invoiceBatch(poolId, 10), 2);
        assertEq(groupBuy.invoiceOf(poolId, musa), 0);
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, musa), supplier));
        assertEq(outstanding(groupBuy.invoiceOf(poolId, chidi)), 200 * 9e6);
    }

    function test_Invoice_RevertsOnFailedPool() public {
        _join(ada, 10);
        _closeAndFinalize();
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.BadState.selector, poolId, GroupBuy.PoolState.Failed));
        groupBuy.invoiceBatch(poolId, 10);
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, ada), supplier));
    }

    function test_Invoice_RevertsBeforeFinalize() public {
        _join(ada, 600);
        vm.warp(deadline + 1);
        groupBuy.close(poolId);
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.BadState.selector, poolId, GroupBuy.PoolState.Closing));
        groupBuy.invoiceBatch(poolId, 10);
    }

    function test_Invoice_MaxOrderTimesMaxPriceFits() public {
        GroupBuy.Tier[] memory t = new GroupBuy.Tier[](1);
        t[0] = GroupBuy.Tier({minQty: 1, unitPrice: groupBuy.MAX_UNIT_PRICE()});
        vm.prank(supplier);
        poolId = groupBuy.openPool(t, deadline, 0);
        _join(ada, type(uint64).max); // capped at MAX_ORDER
        _closeAndFinalize();
        groupBuy.invoiceBatch(poolId, 1);
        assertEq(outstanding(groupBuy.invoiceOf(poolId, ada)), uint64(groupBuy.MAX_ORDER()) * groupBuy.MAX_UNIT_PRICE());
    }

    // ---------------------------------------------------------------- ACL

    function test_ACL_TotalReadableByNobody() public {
        _join(ada, 300);
        _join(musa, 250);
        euint64 total = groupBuy.totalOf(poolId);
        assertFalse(canDecrypt(total, supplier));
        assertFalse(canDecrypt(total, ada));
        assertFalse(canDecrypt(total, musa));
        assertTrue(canDecrypt(total, address(groupBuy)));
        _closeAndFinalize();
        groupBuy.invoiceBatch(poolId, 10);
        total = groupBuy.totalOf(poolId);
        assertFalse(canDecrypt(total, supplier));
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(total)));
    }

    function test_ACL_OrderOnlyMemberBeforeSuccess() public {
        _join(ada, 300);
        euint64 o = groupBuy.orderOf(poolId, ada);
        assertTrue(canDecrypt(o, ada));
        assertFalse(canDecrypt(o, supplier));
        assertFalse(canDecrypt(o, musa));
        assertFalse(canDecrypt(o, address(netting)));
        _change(ada, 400);
        o = groupBuy.orderOf(poolId, ada);
        assertTrue(canDecrypt(o, ada));
        assertFalse(canDecrypt(o, supplier));
    }

    // ---------------------------------------------------------------- pool invoices in clearing

    /// The demo story: the pool creates invoices to the supplier, then a loop clears.
    function test_PoolInvoiceClearsInLoop() public {
        _join(ada, 1_000);
        _closeAndFinalize(); // ada owes supplier 1000 x 8e6 = 8,000e6
        groupBuy.invoiceBatch(poolId, 1);
        uint256 poolInv = groupBuy.invoiceOf(poolId, ada);
        uint256 back = issueActive(ada, supplier, 3_000e6); // supplier owes ada
        consent(ada);
        consent(supplier);
        netting.clear(ids2(poolInv, back));
        assertEq(outstanding(poolInv), 5_000e6);
        assertEq(outstanding(back), 0);
    }
}
