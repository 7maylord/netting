// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting} from "../src/Netting.sol";

/// @dev CLR-1, CLR-2, CLR-3, CLR-4, CLR-5.
contract ClearingTest is NettingBase {
    // ---------------------------------------------------------------- happy paths

    /// The demo loop: chidi owes ada 4.0m, ada owes musa 2.5m, musa owes chidi 3.0m.
    function test_Clear_ThreeFirmLoop() public {
        uint256 a = issueActive(ada, chidi, 4_000_000e6);
        uint256 b = issueActive(musa, ada, 2_500_000e6);
        uint256 c = issueActive(chidi, musa, 3_000_000e6);
        consent(ada);
        consent(musa);
        consent(chidi);

        vm.expectEmit(true, false, false, true);
        emit Netting.CycleCleared(1, ids3(a, b, c));
        vm.prank(clearer);
        uint256 cycleId = netting.clear(ids3(a, b, c));

        assertEq(cycleId, 1);
        assertEq(netting.cycleCount(), 1);
        assertEq(outstanding(a), 1_500_000e6);
        assertEq(outstanding(b), 0);
        assertEq(outstanding(c), 500_000e6);
        // The original amounts never change.
        assertEq(original(a), 4_000_000e6);
        assertEq(original(b), 2_500_000e6);
        assertEq(original(c), 3_000_000e6);
        // Each firm cleared 2.5m of receivables.
        assertEq(cleared(ada), 2_500_000e6);
        assertEq(cleared(musa), 2_500_000e6);
        assertEq(cleared(chidi), 2_500_000e6);
        // Status stays Active: the rest can still be paid.
        assertEq(uint8(netting.statusOf(a)), uint8(Netting.Status.Active));
    }

    function test_Clear_StartIndexDoesNotMatter() public {
        uint256 a = issueActive(ada, chidi, 40);
        uint256 b = issueActive(musa, ada, 25);
        uint256 c = issueActive(chidi, musa, 30);
        consent(ada);
        consent(musa);
        consent(chidi);
        netting.clear(ids3(b, c, a));
        assertEq(outstanding(a), 15);
        assertEq(outstanding(b), 0);
        assertEq(outstanding(c), 5);
    }

    function test_Clear_TwoFirmLoop() public {
        uint256 a = issueActive(ada, musa, 700); // musa owes ada
        uint256 b = issueActive(musa, ada, 300); // ada owes musa
        consent(ada);
        consent(musa);
        netting.clear(ids2(a, b));
        assertEq(outstanding(a), 400);
        assertEq(outstanding(b), 0);
    }

    function test_Clear_EqualAmountsClearAll() public {
        uint256 a = issueActive(ada, musa, 500);
        uint256 b = issueActive(musa, ada, 500);
        consent(ada);
        consent(musa);
        netting.clear(ids2(a, b));
        assertEq(outstanding(a), 0);
        assertEq(outstanding(b), 0);
    }

    function test_Clear_Loop4() public {
        _loopOfSize(4);
    }

    function test_Clear_Loop8() public {
        _loopOfSize(8);
    }

    function test_Clear_Loop16() public {
        _loopOfSize(16);
    }

    /// Minimum in the last position, and an odd size, to test the tree min carry.
    function test_Clear_Loop5_MinLast() public {
        address[] memory firms = firmList(5);
        uint64[] memory amts = new uint64[](5);
        (amts[0], amts[1], amts[2], amts[3], amts[4]) = (90, 80, 70, 60, 7);
        consentAll(firms);
        uint256[] memory ids = makeLoop(firms, amts);
        netting.clear(ids);
        for (uint256 i; i < 5; ++i) {
            assertEq(outstanding(ids[i]), amts[i] - 7);
        }
    }

    function test_Clear_Loop7_MinFirst() public {
        address[] memory firms = firmList(7);
        uint64[] memory amts = new uint64[](7);
        for (uint256 i; i < 7; ++i) {
            amts[i] = uint64(100 + i);
        }
        amts[0] = 3;
        consentAll(firms);
        uint256[] memory ids = makeLoop(firms, amts);
        netting.clear(ids);
        for (uint256 i; i < 7; ++i) {
            assertEq(outstanding(ids[i]), amts[i] - 3);
        }
    }

    /// A firm can sit twice in one loop (figure eight): ada -> musa -> ada -> chidi -> ada.
    function test_Clear_FigureEight() public {
        uint256 e1 = issueActive(musa, ada, 50); // ada owes musa
        uint256 e2 = issueActive(ada, musa, 60); // musa owes ada
        uint256 e3 = issueActive(chidi, ada, 70); // ada owes chidi
        uint256 e4 = issueActive(ada, chidi, 80); // chidi owes ada
        consent(ada);
        consent(musa);
        consent(chidi);
        uint256[] memory ids = new uint256[](4);
        (ids[0], ids[1], ids[2], ids[3]) = (e1, e2, e3, e4);
        netting.clear(ids);
        assertEq(outstanding(e1), 0);
        assertEq(outstanding(e2), 10);
        assertEq(outstanding(e3), 20);
        assertEq(outstanding(e4), 30);
        // ada is creditor of two edges in the loop, so it cleared 2 x 50.
        assertEq(cleared(ada), 100);
        assertEq(cleared(musa), 50);
        assertEq(cleared(chidi), 50);
    }

    /// Parallel invoices between the same two firms are separate edges.
    function test_Clear_ParallelEdgesUseOnlyGivenIds() public {
        uint256 a1 = issueActive(ada, musa, 100);
        uint256 a2 = issueActive(ada, musa, 999); // not in the loop
        uint256 b = issueActive(musa, ada, 40);
        consent(ada);
        consent(musa);
        netting.clear(ids2(a1, b));
        assertEq(outstanding(a1), 60);
        assertEq(outstanding(a2), 999);
        assertEq(outstanding(b), 0);
    }

    function test_Clear_ZeroEdgeIsNoOp() public {
        uint256 a = issueActive(ada, musa, 100);
        uint256 b = issueActive(musa, ada, 40);
        consent(ada);
        consent(musa);
        netting.clear(ids2(a, b));
        netting.clear(ids2(a, b)); // b is 0 now
        assertEq(outstanding(a), 60);
        assertEq(outstanding(b), 0);
        assertEq(cleared(ada), 40);
        assertEq(netting.cycleCount(), 2);
    }

    function test_Clear_RepeatedLoopsAddToClearedTotal() public {
        uint256 a = issueActive(ada, musa, 100);
        uint256 b = issueActive(musa, ada, 40);
        uint256 c = issueActive(musa, ada, 25);
        consent(ada);
        consent(musa);
        netting.clear(ids2(a, b));
        netting.clear(ids2(a, c));
        assertEq(outstanding(a), 35);
        assertEq(cleared(ada), 65);
        assertEq(cleared(musa), 65);
    }

    function test_Clear_AfterPartialPay() public {
        uint256 a = issueActive(ada, musa, 100);
        uint256 b = issueActive(musa, ada, 90);
        fund(ada, 1_000);
        pay(ada, b, 60); // b is now 30
        consent(ada);
        consent(musa);
        netting.clear(ids2(a, b));
        assertEq(outstanding(a), 70);
        assertEq(outstanding(b), 0);
    }

    // ---------------------------------------------------------------- CLR-4 net position

    function test_Clear_NetPositionUnchanged() public {
        uint256 a = issueActive(ada, chidi, 4_000);
        uint256 b = issueActive(musa, ada, 2_500);
        uint256 c = issueActive(chidi, musa, 3_000);
        uint256 x = issueActive(ada, bola, 777); // outside the loop
        consent(ada);
        consent(musa);
        consent(chidi);
        consent(bola);
        uint256[] memory all = new uint256[](4);
        (all[0], all[1], all[2], all[3]) = (a, b, c, x);
        address[4] memory firms = [ada, musa, chidi, bola];
        int256[4] memory before;
        for (uint256 i; i < 4; ++i) {
            before[i] = _net(firms[i], all);
        }
        netting.clear(ids3(a, b, c));
        for (uint256 i; i < 4; ++i) {
            assertEq(_net(firms[i], all), before[i]);
        }
        assertEq(outstanding(x), 777);
    }

    // ---------------------------------------------------------------- reverts: shape

    function test_Clear_RevertsOnEmpty() public {
        vm.expectRevert(abi.encodeWithSelector(Netting.BadLength.selector, 0));
        netting.clear(new uint256[](0));
    }

    function test_Clear_RevertsOnOne() public {
        uint256 a = issueActive(ada, musa, 1);
        uint256[] memory ids = new uint256[](1);
        ids[0] = a;
        vm.expectRevert(abi.encodeWithSelector(Netting.BadLength.selector, 1));
        netting.clear(ids);
    }

    function test_Clear_RevertsOn17() public {
        vm.expectRevert(abi.encodeWithSelector(Netting.BadLength.selector, 17));
        netting.clear(new uint256[](17));
    }

    function test_Clear_RevertsOnNotALoop() public {
        uint256 a = issueActive(ada, musa, 10); // musa owes ada
        uint256 b = issueActive(chidi, ada, 10); // ada owes chidi
        uint256 c = issueActive(bola, chidi, 10); // chidi owes bola; bola is not musa
        consent(ada);
        consent(musa);
        consent(chidi);
        consent(bola);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotACycle.selector, 2));
        netting.clear(ids3(a, b, c));
    }

    function test_Clear_RevertsOnWrongDirection() public {
        uint256 a = issueActive(ada, chidi, 40);
        uint256 b = issueActive(musa, ada, 25);
        uint256 c = issueActive(chidi, musa, 30);
        consent(ada);
        consent(musa);
        consent(chidi);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotACycle.selector, 0));
        netting.clear(ids3(a, c, b)); // reversed order
    }

    function test_Clear_RevertsOnDuplicateIds() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        consent(ada);
        consent(musa);
        uint256[] memory ids = new uint256[](4);
        (ids[0], ids[1], ids[2], ids[3]) = (a, b, a, b); // a valid loop shape, but reused ids
        vm.expectRevert(abi.encodeWithSelector(Netting.DuplicateInvoice.selector, a));
        netting.clear(ids);
    }

    function test_Clear_RevertsOnUnknownId() public {
        uint256 a = issueActive(ada, musa, 10);
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownInvoice.selector, 99));
        netting.clear(ids2(99, a));
    }

    // ---------------------------------------------------------------- reverts: status

    function test_Clear_RevertsOnProposed() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueProposed(musa, ada, 10);
        consent(ada);
        consent(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, b, Netting.Status.Proposed));
        netting.clear(ids2(a, b));
    }

    function test_Clear_RevertsOnRejected() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueProposed(musa, ada, 10);
        vm.prank(ada);
        netting.reject(b);
        consent(ada);
        consent(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, b, Netting.Status.Rejected));
        netting.clear(ids2(a, b));
    }

    function test_Clear_RevertsOnClosed() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        vm.prank(ada);
        netting.close(a);
        consent(ada);
        consent(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, a, Netting.Status.Closed));
        netting.clear(ids2(a, b));
    }

    // ---------------------------------------------------------------- reverts: consent (CLR-3)

    function test_Clear_RevertsWithoutAnyConsent() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotTrusted.selector, ada, musa));
        netting.clear(ids2(a, b));
    }

    function test_Clear_RevertsWhenOneFirmMissing() public {
        uint256 a = issueActive(ada, chidi, 40);
        uint256 b = issueActive(musa, ada, 25);
        uint256 c = issueActive(chidi, musa, 30);
        consent(ada);
        consent(chidi);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotTrusted.selector, musa, ada));
        netting.clear(ids3(a, b, c));
    }

    function test_Clear_RevertsAfterConsentWithdrawn() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        consent(ada);
        consent(musa);
        vm.prank(ada);
        netting.setClearingPeers(one(musa), false);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotTrusted.selector, ada, musa));
        netting.clear(ids2(a, b));
    }

    /// M-1 regression. Every firm in a cleared loop learns the loop minimum. Ada and musa trust
    /// each other, not chidi. Chidi is owed by musa and owes ada, so it can build the loop
    /// chidi -> ada -> musa -> chidi. Under a global consent flag that cleared, and chidi saw its
    /// own invoice drop by 5: the exact amount ada owes musa, an invoice chidi is not party to.
    function test_Clear_RevertsWhenAFirmDoesNotTrustAThirdParty() public {
        uint256 x = issueActive(ada, chidi, 100); // chidi owes ada
        uint256 y = issueActive(musa, ada, 5); // ada owes musa: the private invoice
        uint256 z = issueActive(chidi, musa, 100); // musa owes chidi
        vm.prank(ada);
        netting.setClearingPeers(one(musa), true);
        vm.prank(musa);
        netting.setClearingPeers(one(ada), true);
        consent(chidi); // the attacker trusts everyone; that does not help it

        vm.prank(chidi);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotTrusted.selector, ada, chidi));
        netting.clear(ids3(x, y, z));
        assertEq(outstanding(x), 100); // chidi learned nothing

        // Once ada and musa both accept chidi, the same loop clears.
        consent(ada);
        consent(musa);
        netting.clear(ids3(x, y, z));
        assertEq(outstanding(x), 95);
        assertEq(outstanding(y), 0);
    }

    /// Trust is one-way: musa trusting ada does not let ada clear with musa.
    function test_Clear_RevertsOnOneWayTrust() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        vm.prank(musa);
        netting.setClearingPeers(one(ada), true);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotTrusted.selector, ada, musa));
        netting.clear(ids2(a, b));
    }

    function test_Clear_FailedCallChangesNothing() public {
        uint256 a = issueActive(ada, chidi, 40);
        uint256 b = issueActive(musa, ada, 25);
        uint256 c = issueActive(chidi, musa, 30);
        consent(ada);
        consent(chidi);
        vm.expectRevert();
        netting.clear(ids3(a, b, c));
        assertEq(outstanding(a), 40);
        assertEq(outstanding(b), 25);
        assertEq(outstanding(c), 30);
        assertEq(netting.cycleCount(), 0);
    }

    // ---------------------------------------------------------------- helpers

    function _loopOfSize(uint256 k) internal {
        address[] memory firms = firmList(k);
        uint64[] memory amts = new uint64[](k);
        uint64 min = type(uint64).max;
        for (uint256 i; i < k; ++i) {
            amts[i] = uint64(1_000 + ((i * 7919) % 997));
            if (amts[i] < min) min = amts[i];
        }
        consentAll(firms);
        uint256[] memory ids = makeLoop(firms, amts);
        netting.clear(ids);
        uint256 zeros;
        for (uint256 i; i < k; ++i) {
            uint64 left = outstanding(ids[i]);
            assertEq(left, amts[i] - min);
            if (left == 0) ++zeros;
            assertEq(cleared(firms[i]), min);
        }
        assertGe(zeros, 1);
    }

    /// what the firm is owed minus what it owes, over `ids`
    function _net(address firm, uint256[] memory ids) internal returns (int256 net) {
        for (uint256 i; i < ids.length; ++i) {
            (address cr, address db,,,) = netting.invoiceOf(ids[i]);
            int256 o = int256(uint256(outstanding(ids[i])));
            if (cr == firm) net += o;
            if (db == firm) net -= o;
        }
    }
}
