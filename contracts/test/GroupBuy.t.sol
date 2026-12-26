// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting, SideInput} from "../src/Netting.sol";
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

    /// The supplier's offer is public: it sells from the app wallet of its account.
    function _open3() internal returns (uint256 id) {
        id = _open(_tiers3(), deadline, 30);
    }

    function _open(GroupBuy.Tier[] memory t, uint64 until, uint64 credit) internal returns (uint256) {
        (SideInput memory s, bytes memory p) = encSide(supplier, app(supplier), address(groupBuy));
        vm.prank(app(supplier));
        return groupBuy.openPool(t, until, credit, s, p);
    }

    function _openReverts(GroupBuy.Tier[] memory t, uint64 until, uint64 credit, bytes4 err) internal {
        (SideInput memory s, bytes memory p) = encSide(supplier, app(supplier), address(groupBuy));
        vm.prank(app(supplier));
        vm.expectRevert(err);
        groupBuy.openPool(t, until, credit, s, p);
    }

    /// The wallet a member uses with the supplier. Only the two of them know whose it is.
    function _mem(address member) internal returns (address) {
        return wal(member, supplier);
    }

    function _join(address member, uint64 qty) internal {
        (externalEuint64 h, SideInput memory s, bytes memory p) =
            encAmountSide(qty, member, _mem(member), address(groupBuy));
        vm.prank(_mem(member));
        groupBuy.join(poolId, h, s, p);
    }

    /// `from` tries to join `id` and is refused with `err`.
    function _joinReverts(uint256 id, address from, bytes memory err) internal {
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(1, ada, from, address(groupBuy));
        vm.prank(from);
        vm.expectRevert(err);
        groupBuy.join(id, h, s, p);
    }

    function _change(address member, uint64 qty) internal {
        (externalEuint64 h, bytes memory p) = encryptUint64(qty, address(groupBuy), _mem(member));
        vm.prank(_mem(member));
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

    function test_Open_StoresTerms() public {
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
        assertEq(s, app(supplier));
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
        assertEq(_open(t, deadline, 0), 2);
    }

    function test_Open_RevertsOnNoTiers() public {
        _openReverts(new GroupBuy.Tier[](0), deadline, 30, GroupBuy.BadTiers.selector);
    }

    function test_Open_RevertsOnFourTiers() public {
        GroupBuy.Tier[] memory t = new GroupBuy.Tier[](4);
        for (uint256 i; i < 4; ++i) {
            t[i] = GroupBuy.Tier({minQty: uint64(100 * (i + 1)), unitPrice: 1});
        }
        _openReverts(t, deadline, 30, GroupBuy.BadTiers.selector);
    }

    function test_Open_RevertsOnTiersNotRising() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[2].minQty = 500; // equal to tier 2
        _openReverts(t, deadline, 30, GroupBuy.BadTiers.selector);
    }

    /// L-1 regression. If a higher tier could cost more per unit, the supplier could join from a
    /// second address to push the pool total over it, and bill every member at the dearer price.
    function test_Open_RevertsOnPriceNotFalling() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[1].unitPrice = t[0].unitPrice; // equal
        _openReverts(t, deadline, 30, GroupBuy.BadTiers.selector);
        t = _tiers3();
        t[2].unitPrice = 1e12; // dearer than tier 2
        _openReverts(t, deadline, 30, GroupBuy.BadTiers.selector);
    }

    function test_Open_RevertsOnZeroQtyOrPrice() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[0].minQty = 0;
        _openReverts(t, deadline, 30, GroupBuy.BadTiers.selector);
        t = _tiers3();
        t[1].unitPrice = 0;
        _openReverts(t, deadline, 30, GroupBuy.BadTiers.selector);
    }

    function test_Open_RevertsOnPriceAboveCap() public {
        GroupBuy.Tier[] memory t = _tiers3();
        t[0].unitPrice = groupBuy.MAX_UNIT_PRICE() + 1;
        _openReverts(t, deadline, 30, GroupBuy.BadTiers.selector);
    }

    function test_Open_RevertsOnPastDeadline() public {
        _openReverts(_tiers3(), uint64(block.timestamp), 30, GroupBuy.BadDeadline.selector);
    }

    function test_Open_RevertsOnLongCredit() public {
        _openReverts(_tiers3(), deadline, 366, GroupBuy.BadCreditDays.selector);
    }

    function test_Constructor_RevertsOnZeroNetting() public {
        vm.expectRevert(GroupBuy.ZeroAddress.selector);
        new GroupBuy(Netting(address(0)));
    }

    // ---------------------------------------------------------------- GB-2 orders

    function test_Join_StoresOrderAndTotal() public {
        _join(ada, 300);
        _join(musa, 250);
        assertEq(plaintextOf(groupBuy.orderOf(poolId, _mem(ada))), 300);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 550);
        assertEq(groupBuy.membersOf(poolId).length, 2);
        assertEq(uint8(groupBuy.memberState(poolId, _mem(ada))), uint8(GroupBuy.MemberState.Active));
        (,,,,,, uint32 members,) = groupBuy.poolOf(poolId);
        assertEq(members, 2);
    }

    function test_Join_RevertsTwice() public {
        _join(ada, 300);
        _joinReverts(poolId, _mem(ada), abi.encodeWithSelector(GroupBuy.AlreadyMember.selector, poolId, _mem(ada)));
    }

    function test_Join_SupplierCannotJoin() public {
        _joinReverts(poolId, app(supplier), abi.encodeWithSelector(GroupBuy.SupplierCannotJoin.selector, poolId));
    }

    function test_Join_RevertsAfterDeadline() public {
        vm.warp(deadline + 1);
        _joinReverts(poolId, _mem(ada), abi.encodeWithSelector(GroupBuy.DeadlinePassed.selector, poolId));
    }

    function test_Join_AtDeadlineStillOpen() public {
        vm.warp(deadline);
        _join(ada, 10);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 10);
    }

    function test_Join_UnknownPool() public {
        _joinReverts(9, _mem(ada), abi.encodeWithSelector(GroupBuy.UnknownPool.selector, 9));
    }

    function test_Join_OrderCappedAtMax() public {
        _join(ada, type(uint64).max);
        assertEq(plaintextOf(groupBuy.orderOf(poolId, _mem(ada))), groupBuy.MAX_ORDER());
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), groupBuy.MAX_ORDER());
    }

    function test_Change_UpdatesOrderAndTotal() public {
        _join(ada, 300);
        _join(musa, 250);
        _change(ada, 100);
        assertEq(plaintextOf(groupBuy.orderOf(poolId, _mem(ada))), 100);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 350);
        _change(ada, 900);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 1_150);
    }

    function test_Change_OnlyMember() public {
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), _mem(ada));
        vm.prank(_mem(ada));
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.NotMember.selector, poolId, _mem(ada)));
        groupBuy.changeOrder(poolId, h, p);
    }

    function test_Change_RevertsAfterDeadline() public {
        _join(ada, 300);
        vm.warp(deadline + 1);
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(groupBuy), _mem(ada));
        vm.prank(_mem(ada));
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.DeadlinePassed.selector, poolId));
        groupBuy.changeOrder(poolId, h, p);
    }

    function test_Cancel_RemovesOrderFromTotal() public {
        _join(ada, 300);
        _join(musa, 250);
        vm.expectEmit(true, true, false, false);
        emit GroupBuy.OrderCancelled(poolId, _mem(ada));
        vm.prank(_mem(ada));
        groupBuy.cancelOrder(poolId);
        assertEq(plaintextOf(groupBuy.totalOf(poolId)), 250);
        assertEq(uint8(groupBuy.memberState(poolId, _mem(ada))), uint8(GroupBuy.MemberState.Cancelled));
        (,,,,,, uint32 members,) = groupBuy.poolOf(poolId);
        assertEq(members, 1);
    }

    function test_Cancel_OnlyActiveMember() public {
        vm.prank(_mem(ada));
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.NotMember.selector, poolId, _mem(ada)));
        groupBuy.cancelOrder(poolId);
        _join(ada, 1);
        vm.prank(_mem(ada));
        groupBuy.cancelOrder(poolId);
        vm.prank(_mem(ada));
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.NotMember.selector, poolId, _mem(ada)));
        groupBuy.cancelOrder(poolId);
    }

    function test_Cancel_ThenRejoinDoesNotDuplicate() public {
        _join(ada, 300);
        vm.prank(_mem(ada));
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
        vm.prank(_mem(musa));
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
        uint256 other = _open3();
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
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, _mem(ada)), app(supplier)));

        uint256 issued = groupBuy.invoiceBatch(poolId, 10);
        assertEq(issued, 3);
        address[3] memory members = [ada, musa, chidi];
        uint64[3] memory qty = [uint64(300), 250, 450];
        for (uint256 i; i < 3; ++i) {
            uint256 id = groupBuy.invoiceOf(poolId, _mem(members[i]));
            Netting.Invoice memory inv = netting.invoiceOf(id);
            assertEq(inv.creditor.wallet, app(supplier));
            assertEq(inv.debtor.wallet, _mem(members[i]));
            assertEq(inv.dueDate, deadline + 30 days);
            assertEq(uint8(inv.status), uint8(Netting.Status.Active));
            assertEq(inv.poolId, poolId);
            assertTrue(inv.creditor.clears && inv.debtor.clears);
            assertNotEq(inv.creditor.code, bytes11(0)); // the clearer needs both codes to find loops
            assertNotEq(inv.debtor.code, bytes11(0));
            assertEq(outstanding(id), qty[i] * 8e6);
            assertTrue(canDecrypt(inv.outstanding, app(supplier)));
            assertTrue(canDecrypt(inv.outstanding, _mem(members[i])));
            assertTrue(canDecrypt(groupBuy.orderOf(poolId, _mem(members[i])), app(supplier)));
        }
        // Members cannot read each other's invoices or orders.
        assertFalse(canDecrypt(outstandingOf(groupBuy.invoiceOf(poolId, _mem(ada))), _mem(musa)));
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, _mem(ada)), _mem(musa)));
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
        vm.prank(_mem(musa));
        groupBuy.cancelOrder(poolId);
        _closeAndFinalize(); // 800 -> tier 2
        assertEq(groupBuy.invoiceBatch(poolId, 10), 2);
        assertEq(groupBuy.invoiceOf(poolId, _mem(musa)), 0);
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, _mem(musa)), app(supplier)));
        assertEq(outstanding(groupBuy.invoiceOf(poolId, _mem(chidi))), 200 * 9e6);
    }

    function test_Invoice_RevertsOnFailedPool() public {
        _join(ada, 10);
        _closeAndFinalize();
        vm.expectRevert(abi.encodeWithSelector(GroupBuy.BadState.selector, poolId, GroupBuy.PoolState.Failed));
        groupBuy.invoiceBatch(poolId, 10);
        assertFalse(canDecrypt(groupBuy.orderOf(poolId, _mem(ada)), app(supplier)));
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
        poolId = _open(t, deadline, 0);
        _join(ada, type(uint64).max); // capped at MAX_ORDER
        _closeAndFinalize();
        groupBuy.invoiceBatch(poolId, 1);
        assertEq(
            outstanding(groupBuy.invoiceOf(poolId, _mem(ada))), uint64(groupBuy.MAX_ORDER()) * groupBuy.MAX_UNIT_PRICE()
        );
    }

    // ---------------------------------------------------------------- ACL

    function test_ACL_TotalReadableByNobody() public {
        _join(ada, 300);
        _join(musa, 250);
        euint64 total = groupBuy.totalOf(poolId);
        assertFalse(canDecrypt(total, app(supplier)));
        assertFalse(canDecrypt(total, _mem(ada)));
        assertFalse(canDecrypt(total, _mem(musa)));
        assertTrue(canDecrypt(total, address(groupBuy)));
        _closeAndFinalize();
        groupBuy.invoiceBatch(poolId, 10);
        total = groupBuy.totalOf(poolId);
        assertFalse(canDecrypt(total, app(supplier)));
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(total)));
    }

    function test_ACL_OrderOnlyMemberBeforeSuccess() public {
        _join(ada, 300);
        euint64 o = groupBuy.orderOf(poolId, _mem(ada));
        assertTrue(canDecrypt(o, _mem(ada)));
        assertFalse(canDecrypt(o, ada)); // her own wallet on the list would say she joined
        assertFalse(canDecrypt(o, app(supplier)));
        assertFalse(canDecrypt(o, _mem(musa)));
        assertFalse(canDecrypt(o, address(netting)));
        _change(ada, 400);
        o = groupBuy.orderOf(poolId, _mem(ada));
        assertTrue(canDecrypt(o, _mem(ada)));
        assertFalse(canDecrypt(o, app(supplier)));
    }

    // ---------------------------------------------------------------- pool invoices in clearing and payment

    /// The demo story: the pool creates invoices to the supplier, then a loop clears, then the rest is paid.
    function test_PoolInvoiceClearsInLoopAndIsPaid() public {
        _join(ada, 1_000);
        _closeAndFinalize(); // ada owes supplier 1000 x 8e6 = 8,000e6
        groupBuy.invoiceBatch(poolId, 1);
        uint256 poolInv = groupBuy.invoiceOf(poolId, _mem(ada));
        uint256 back = issueActive(ada, supplier, 3_000e6); // supplier owes ada
        clear(ids2(poolInv, back));
        assertEq(outstanding(poolInv), 5_000e6);
        assertEq(outstanding(back), 0);

        fund(ada, 9_000e6);
        openAccount(supplier);
        pay(ada, supplier, poolInv, 5_000e6);
        assertEq(outstanding(poolInv), 0);
        assertEq(balanceOf(supplier), 5_000e6);
        assertEq(balanceOf(ada), 4_000e6);
    }

    /// A member keeps its answer on clearing when its order becomes an invoice.
    function test_PoolInvoiceKeepsClearingOff() public {
        (externalEuint64 h, SideInput memory s, bytes memory p) =
            encAmountSide(1_000, ada, _mem(ada), address(groupBuy));
        s.clears = false;
        vm.prank(_mem(ada));
        groupBuy.join(poolId, h, s, p);
        _closeAndFinalize();
        groupBuy.invoiceBatch(poolId, 1);
        assertFalse(netting.invoiceOf(groupBuy.invoiceOf(poolId, _mem(ada))).debtor.clears);
    }
}
