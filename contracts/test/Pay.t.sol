// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting} from "../src/Netting.sol";
import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";

/// @dev INV-4. A payment moves at most the outstanding balance, and the invoice goes down only
///      by what really moved.
contract PayTest is NettingBase {
    uint256 internal id;

    function setUp() public override {
        super.setUp();
        id = issueActive(ada, musa, 1_000e6);
        fund(musa, 5_000e6);
    }

    function test_Pay_Partial() public {
        euint64 moved = pay(musa, id, 400e6);
        assertEq(plaintextOf(moved), 400e6);
        assertEq(outstanding(id), 600e6);
        assertEq(original(id), 1_000e6);
        assertEq(balanceOf(musa), 4_600e6);
        assertEq(balanceOf(ada), 400e6);
    }

    function test_Pay_Full() public {
        pay(musa, id, 1_000e6);
        assertEq(outstanding(id), 0);
        assertEq(balanceOf(ada), 1_000e6);
        // Status stays Active until the creditor closes it.
        assertEq(uint8(netting.statusOf(id)), uint8(Netting.Status.Active));
    }

    function test_Pay_OverpayCappedAtOutstanding() public {
        euint64 moved = pay(musa, id, 3_000e6);
        assertEq(plaintextOf(moved), 1_000e6);
        assertEq(outstanding(id), 0);
        assertEq(balanceOf(musa), 4_000e6);
        assertEq(balanceOf(ada), 1_000e6);
    }

    function test_Pay_PayingZeroBalanceInvoiceMovesNothing() public {
        pay(musa, id, 1_000e6);
        euint64 moved = pay(musa, id, 50e6);
        assertEq(plaintextOf(moved), 0);
        assertEq(balanceOf(musa), 4_000e6);
    }

    function test_Pay_LowBalanceMovesZeroAndKeepsDebt() public {
        uint256 id2 = issueActive(chidi, bola, 800e6);
        fund(bola, 100e6); // less than the 300 that bola tries to pay
        euint64 moved = pay(bola, id2, 300e6);
        assertEq(plaintextOf(moved), 0);
        assertEq(outstanding(id2), 800e6);
        assertEq(balanceOf(bola), 100e6);
        assertEq(balanceOf(chidi), 0);
    }

    function test_Pay_NoTokenBalanceAtAll() public {
        uint256 id2 = issueActive(chidi, bola, 800e6);
        vm.prank(bola);
        token.setOperator(address(netting), type(uint48).max);
        euint64 moved = pay(bola, id2, 300e6);
        assertEq(plaintextOf(moved), 0);
        assertEq(outstanding(id2), 800e6);
    }

    function test_Pay_RevertsWithoutOperator() public {
        uint256 id2 = issueActive(chidi, bola, 800e6);
        token.faucet(bola, 1_000e6); // funded, but Netting is not an operator
        (externalEuint64 h, bytes memory p) = enc(100e6, address(netting), bola);
        vm.prank(bola);
        vm.expectRevert();
        netting.pay(id2, h, p);
    }

    function test_Pay_OnlyDebtor() public {
        fund(ada, 1_000e6);
        (externalEuint64 h, bytes memory p) = enc(100e6, address(netting), ada);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotDebtor.selector, id));
        netting.pay(id, h, p);
    }

    function test_Pay_RevertsOnProposed() public {
        uint256 id2 = issueProposed(ada, musa, 10e6);
        (externalEuint64 h, bytes memory p) = enc(1e6, address(netting), musa);
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id2, Netting.Status.Proposed));
        netting.pay(id2, h, p);
    }

    function test_Pay_RevertsOnRejected() public {
        uint256 id2 = issueProposed(ada, musa, 10e6);
        vm.prank(musa);
        netting.reject(id2);
        (externalEuint64 h, bytes memory p) = enc(1e6, address(netting), musa);
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id2, Netting.Status.Rejected));
        netting.pay(id2, h, p);
    }

    function test_Pay_EmitsEvent() public {
        (externalEuint64 h, bytes memory p) = enc(1e6, address(netting), musa);
        vm.expectEmit(true, false, false, false);
        emit Netting.InvoicePaid(id);
        vm.prank(musa);
        netting.pay(id, h, p);
    }

    function test_Pay_SeveralPartsAddUp() public {
        pay(musa, id, 100e6);
        pay(musa, id, 250e6);
        pay(musa, id, 50e6);
        assertEq(outstanding(id), 600e6);
        assertEq(balanceOf(ada), 400e6);
    }

    function test_Pay_AfterClearingPaysOnlyRest() public {
        // musa owes ada 1000 (id), ada owes chidi 700 (b), chidi owes musa 300 (c).
        uint256 b = issueActive(chidi, ada, 700e6);
        uint256 c = issueActive(musa, chidi, 300e6);
        consent(ada);
        consent(musa);
        consent(chidi);
        netting.clear(ids3(id, b, c)); // loop minimum is 300
        assertEq(outstanding(id), 700e6);
        euint64 moved = pay(musa, id, 1_000e6);
        assertEq(plaintextOf(moved), 700e6);
        assertEq(outstanding(id), 0);
    }

    // ---------------------------------------------------------------- ACL of the payment

    function test_Pay_MovedAmountOnlyForParties() public {
        euint64 moved = pay(musa, id, 400e6);
        assertTrue(canDecrypt(moved, ada));
        assertTrue(canDecrypt(moved, musa));
        assertFalse(canDecrypt(moved, outsider));
        assertFalse(canDecrypt(moved, clearer));
    }

    function test_Pay_NewOutstandingOnlyForParties() public {
        pay(musa, id, 400e6);
        euint64 h = netting.outstandingOf(id);
        assertTrue(canDecrypt(h, ada));
        assertTrue(canDecrypt(h, musa));
        assertTrue(canDecrypt(h, address(netting)));
        assertFalse(canDecrypt(h, outsider));
        assertFalse(canDecrypt(h, address(token)));
    }
}
