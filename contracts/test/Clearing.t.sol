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

        vm.expectEmit(true, false, false, true);
        emit Netting.CycleCleared(1, ids3(a, b, c));
        uint256 cycleId = clear(ids3(a, b, c));

        assertEq(cycleId, 1);
        assertEq(netting.cycleCount(), 1);
        assertEq(outstanding(a), 1_500_000e6);
        assertEq(outstanding(b), 0);
        assertEq(outstanding(c), 500_000e6);
        // The original amounts never change.
        assertEq(original(a), 4_000_000e6);
        assertEq(original(b), 2_500_000e6);
        assertEq(original(c), 3_000_000e6);
        // Status stays Active: the rest can still be paid.
        assertEq(uint8(statusOf(a)), uint8(Netting.Status.Active));
    }

    /// The site shows past loops from this record, without searching the chain's history.
    function test_Clear_KeepsARecordOfTheLoop() public {
        uint256 a = issueActive(ada, musa, 700);
        uint256 b = issueActive(musa, ada, 300);
        vm.roll(1234);
        Netting.Cycle memory c = netting.cycleOf(clear(ids2(a, b)));
        assertEq(c.blockNumber, 1234);
        assertEq(plaintextOf(c.taken), 300);
        assertEq(c.ids.length, 2);
        assertEq(c.ids[0], a);
        assertEq(c.ids[1], b);
    }

    function test_Clear_StartIndexDoesNotMatter() public {
        uint256 a = issueActive(ada, chidi, 40);
        uint256 b = issueActive(musa, ada, 25);
        uint256 c = issueActive(chidi, musa, 30);
        clear(ids3(b, c, a));
        assertEq(outstanding(a), 15);
        assertEq(outstanding(b), 0);
        assertEq(outstanding(c), 5);
    }

    function test_Clear_TwoFirmLoop() public {
        uint256 a = issueActive(ada, musa, 700); // musa owes ada
        uint256 b = issueActive(musa, ada, 300); // ada owes musa
        clear(ids2(a, b));
        assertEq(outstanding(a), 400);
        assertEq(outstanding(b), 0);
    }

    function test_Clear_EqualAmountsClearAll() public {
        uint256 a = issueActive(ada, musa, 500);
        uint256 b = issueActive(musa, ada, 500);
        clear(ids2(a, b));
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

    /// Minimum in the last position, and an odd size, to test the carry when pairs do not work out.
    function test_Clear_Loop5_MinLast() public {
        address[] memory firms = firmList(5);
        uint64[] memory amts = new uint64[](5);
        (amts[0], amts[1], amts[2], amts[3], amts[4]) = (90, 80, 70, 60, 7);
        uint256[] memory ids = makeLoop(firms, amts);
        clear(ids);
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
        uint256[] memory ids = makeLoop(firms, amts);
        clear(ids);
        for (uint256 i; i < 7; ++i) {
            assertEq(outstanding(ids[i]), amts[i] - 3);
        }
    }

    /// A firm can sit twice in one loop (figure eight): ada -> musa -> ada -> chidi -> ada.
    function test_Clear_FigureEight() public {
        uint256[] memory ids = new uint256[](4);
        ids[0] = issueActive(musa, ada, 50); // ada owes musa
        ids[1] = issueActive(ada, musa, 60); // musa owes ada
        ids[2] = issueActive(chidi, ada, 70); // ada owes chidi
        ids[3] = issueActive(ada, chidi, 80); // chidi owes ada
        clear(ids);
        assertEq(outstanding(ids[0]), 0);
        assertEq(outstanding(ids[1]), 10);
        assertEq(outstanding(ids[2]), 20);
        assertEq(outstanding(ids[3]), 30);
    }

    /// Parallel invoices between the same two firms are separate edges.
    function test_Clear_ParallelEdgesUseOnlyGivenIds() public {
        uint256 a1 = issueActive(ada, musa, 100);
        uint256 a2 = issueActive(ada, musa, 999); // not in the loop
        uint256 b = issueActive(musa, ada, 40);
        clear(ids2(a1, b));
        assertEq(outstanding(a1), 60);
        assertEq(outstanding(a2), 999);
        assertEq(outstanding(b), 0);
    }

    function test_Clear_ZeroEdgeIsNoOp() public {
        uint256 a = issueActive(ada, musa, 100);
        uint256 b = issueActive(musa, ada, 40);
        clear(ids2(a, b));
        uint256 again = clear(ids2(a, b)); // b is 0 now
        assertEq(outstanding(a), 60);
        assertEq(outstanding(b), 0);
        assertEq(plaintextOf(netting.cycleOf(again).taken), 0);
    }

    function test_Clear_AfterPartialPay() public {
        uint256 a = issueActive(ada, musa, 100);
        uint256 b = issueActive(musa, ada, 90);
        fund(ada, 1_000);
        openAccount(musa);
        pay(ada, musa, b, 60); // b is now 30
        clear(ids2(a, b));
        assertEq(outstanding(a), 70);
        assertEq(outstanding(b), 0);
    }

    // ---------------------------------------------------------------- CLR-1 the contract checks the loop

    /// The contract cannot refuse a wrong loop, because a refusal would tell everyone which sides do
    /// not belong together. It goes through and takes nothing off.
    function test_Clear_NotALoopTakesNothing() public {
        uint256 a = issueActive(ada, musa, 10); // musa owes ada
        uint256 b = issueActive(chidi, ada, 20); // ada owes chidi
        uint256 c = issueActive(bola, chidi, 30); // chidi owes bola; bola is not musa
        uint256 cycle = clear(ids3(a, b, c));
        _untouched(a, 10);
        _untouched(b, 20);
        _untouched(c, 30);
        assertEq(plaintextOf(netting.cycleOf(cycle).taken), 0);
    }

    /// Every link counts, wherever the break is.
    function test_Clear_OneWrongLinkTakesNothing() public {
        uint256 a = issueActive(ada, chidi, 40); // chidi owes ada
        uint256 b = issueActive(musa, ada, 25); // ada owes musa
        uint256 c = issueActive(chidi, bola, 30); // bola owes chidi; it should be musa
        clear(ids3(a, b, c)); // break between b and c
        clear(ids3(b, c, a)); // the same break, now between the first two
        clear(ids3(c, a, b)); // and now between the last and the first
        _untouched(a, 40);
        _untouched(b, 25);
        _untouched(c, 30);
    }

    function test_Clear_WrongDirectionTakesNothing() public {
        uint256 a = issueActive(ada, chidi, 40);
        uint256 b = issueActive(musa, ada, 25);
        uint256 c = issueActive(chidi, musa, 30);
        clear(ids3(a, c, b)); // reversed order
        _untouched(a, 40);
        _untouched(b, 25);
        _untouched(c, 30);
    }

    /// A firm with a wrong number is only hurting itself: mallory bills musa under a made-up number,
    /// so no loop through that invoice can close.
    function test_Clear_StrangerCannotTakeAFirmsPlace() public {
        uint256 a = issueActive(ada, musa, 100); // musa owes ada
        uint256 b = issueActive(outsider, musa, 100); // not ada: musa owes a stranger
        uint256 c = issueActive(chidi, ada, 100); // ada owes chidi
        uint256 d = issueActive(musa, chidi, 100); // chidi owes musa
        clear(ids3(b, c, d)); // the stranger offers its invoice in place of ada's
        _untouched(b, 100);
        _untouched(c, 100);
        clear(ids3(a, c, d));
        assertEq(outstanding(a), 0);
    }

    // ---------------------------------------------------------------- CLR-4 net position

    function test_Clear_NetPositionUnchanged() public {
        uint256[4] memory ids = [
            issueActive(ada, chidi, 4_000),
            issueActive(musa, ada, 2_500),
            issueActive(chidi, musa, 3_000),
            issueActive(ada, bola, 777) // outside the loop
        ];
        address[4] memory creditors = [ada, musa, chidi, ada];
        address[4] memory debtors = [chidi, ada, musa, bola];
        address[4] memory firms = [ada, musa, chidi, bola];
        int256[4] memory before;
        for (uint256 f; f < 4; ++f) {
            before[f] = _net(firms[f], ids, creditors, debtors);
        }
        clear(ids3(ids[0], ids[1], ids[2]));
        for (uint256 f; f < 4; ++f) {
            assertEq(_net(firms[f], ids, creditors, debtors), before[f]);
        }
        assertEq(outstanding(ids[3]), 777);
    }

    // ---------------------------------------------------------------- reverts: shape

    function test_Clear_RevertsOnEmpty() public {
        vm.expectRevert(abi.encodeWithSelector(Netting.BadLength.selector, 0));
        netting.clear(new uint256[](0));
    }

    function test_Clear_RevertsOnOne() public {
        uint256 a = issueActive(ada, musa, 1);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadLength.selector, 1));
        netting.clear(ids1(a));
    }

    function test_Clear_RevertsOn17() public {
        vm.expectRevert(abi.encodeWithSelector(Netting.BadLength.selector, 17));
        netting.clear(new uint256[](17));
    }

    /// The same invoice twice would take the amount off it twice.
    function test_Clear_RevertsOnDuplicateIds() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        uint256[] memory ids = new uint256[](4);
        (ids[0], ids[1], ids[2], ids[3]) = (a, b, a, b); // a valid loop shape, but reused ids
        vm.prank(clearer);
        vm.expectRevert(abi.encodeWithSelector(Netting.DuplicateInvoice.selector, a));
        netting.clear(ids);
    }

    function test_Clear_RevertsOnUnknownId() public {
        uint256 a = issueActive(ada, musa, 10);
        vm.startPrank(clearer);
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownInvoice.selector, 99));
        netting.clear(ids2(99, a));
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownInvoice.selector, 99));
        netting.clear(ids2(a, 99));
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- reverts: status

    function test_Clear_RevertsOnProposed() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueProposed(musa, ada, 10);
        _revertsWith(a, b, abi.encodeWithSelector(Netting.BadStatus.selector, b, Netting.Status.Proposed));
    }

    function test_Clear_RevertsOnRejected() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueProposed(musa, ada, 10);
        vm.prank(wal(ada, musa));
        netting.reject(b);
        _revertsWith(a, b, abi.encodeWithSelector(Netting.BadStatus.selector, b, Netting.Status.Rejected));
    }

    function test_Clear_RevertsOnClosed() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        vm.prank(wal(ada, musa));
        netting.close(a);
        _revertsWith(a, b, abi.encodeWithSelector(Netting.BadStatus.selector, a, Netting.Status.Closed));
    }

    // ---------------------------------------------------------------- CLR-3 both firms allow it

    /// Each firm in a loop learns the loop minimum, so one firm's no is enough, on either side.
    function test_Clear_RevertsWhenEitherSideSaysNo() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 10);
        address[2] memory sides = [wal(ada, musa), wal(musa, ada)];
        for (uint256 i; i < 2; ++i) {
            setClearing(sides[i], a, false);
            _revertsWith(a, b, abi.encodeWithSelector(Netting.ClearingOff.selector, a));
            setClearing(sides[i], a, true);
        }
        clear(ids2(a, b));
        assertEq(outstanding(a), 0);
    }

    /// CLR-1. Two firms that owe each other need nobody's help.
    function test_Clear_AFirmClearsItsOwnInvoices() public {
        uint256 a = issueActive(ada, musa, 10);
        uint256 b = issueActive(musa, ada, 4);
        address[3] memory strangers = [outsider, ada, wal(ada, chidi)]; // only the wallet on them counts
        for (uint256 i; i < 3; ++i) {
            _notAllowed(strangers[i], ids2(a, b));
        }
        vm.prank(wal(ada, musa));
        netting.clear(ids2(a, b));
        assertEq(outstanding(a), 6);
    }

    /// CLR-1. A firm in a loop learns whether it was a real one. With a stranger's invoice between two
    /// of her own, ada could ask "is this musa owing chidi?" about every invoice on the chain.
    function test_Clear_AFirmCannotTestAStrangersInvoice() public {
        uint256 a = issueActive(musa, ada, 10); // ada owes musa
        uint256 b = issueActive(chidi, musa, 10); // musa owes chidi: none of ada's business
        uint256 c = issueActive(ada, chidi, 10); // chidi owes ada
        _notAllowed(wal(ada, musa), ids3(a, b, c));
        _notAllowed(wal(ada, chidi), ids3(a, b, c));
        clear(ids3(a, b, c)); // the clearer may
        assertEq(outstanding(b), 0);
    }

    function test_Clear_FailedCallChangesNothing() public {
        uint256 a = issueActive(ada, chidi, 40);
        uint256 b = issueActive(musa, ada, 25);
        uint256 c = issueActive(chidi, musa, 30);
        setClearing(wal(musa, chidi), c, false);
        vm.prank(clearer);
        vm.expectRevert();
        netting.clear(ids3(a, b, c));
        _untouched(a, 40);
        _untouched(b, 25);
        _untouched(c, 30);
        assertEq(netting.cycleCount(), 0);
    }

    // ---------------------------------------------------------------- helpers

    function _untouched(uint256 id, uint64 amount) internal {
        assertEq(outstanding(id), amount);
    }

    function _notAllowed(address who, uint256[] memory ids) internal {
        vm.prank(who);
        vm.expectRevert(Netting.NotAllowed.selector);
        netting.clear(ids);
    }

    function _revertsWith(uint256 a, uint256 b, bytes memory err) internal {
        vm.prank(clearer);
        vm.expectRevert(err);
        netting.clear(ids2(a, b));
    }

    function _loopOfSize(uint256 k) internal {
        address[] memory firms = firmList(k);
        uint64[] memory amts = new uint64[](k);
        uint64 min = type(uint64).max;
        for (uint256 i; i < k; ++i) {
            amts[i] = uint64(1_000 + ((i * 7919) % 997));
            if (amts[i] < min) min = amts[i];
        }
        uint256[] memory ids = makeLoop(firms, amts);
        assertEq(plaintextOf(netting.cycleOf(clear(ids)).taken), min);
        uint256 zeros;
        for (uint256 i; i < k; ++i) {
            uint64 left = outstanding(ids[i]);
            assertEq(left, amts[i] - min);
            if (left == 0) ++zeros;
        }
        assertGe(zeros, 1);
    }

    /// what the firm is owed minus what it owes, over `ids`
    function _net(address who, uint256[4] memory ids, address[4] memory creditors, address[4] memory debtors)
        internal
        returns (int256 net)
    {
        for (uint256 i; i < 4; ++i) {
            int256 o = int256(uint256(outstanding(ids[i])));
            if (creditors[i] == who) net += o;
            if (debtors[i] == who) net -= o;
        }
    }
}
