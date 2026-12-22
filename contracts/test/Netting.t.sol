// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting} from "../src/Netting.sol";
import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @dev INV-1, INV-2, INV-5 and admin rules.
contract NettingInvoiceTest is NettingBase {
    // ---------------------------------------------------------------- deploy and admin

    function test_Constructor_RevertsOnZeroToken() public {
        vm.expectRevert(Netting.ZeroAddress.selector);
        new Netting(IERC7984(address(0)));
    }

    function test_SetIssuer_OnlyOnce() public {
        vm.expectRevert(Netting.IssuerAlreadySet.selector);
        netting.setIssuer(address(0xBEEF));
        assertTrue(netting.isIssuer(address(groupBuy)));
        assertFalse(netting.isIssuer(address(0xBEEF)));
    }

    function test_SetIssuer_OnlyOwner() public {
        Netting n = new Netting(IERC7984(address(token)));
        vm.prank(ada);
        vm.expectRevert(Netting.NotOwner.selector);
        n.setIssuer(ada);
    }

    function test_SetIssuer_RejectsZero() public {
        Netting n = new Netting(IERC7984(address(token)));
        vm.expectRevert(Netting.ZeroAddress.selector);
        n.setIssuer(address(0));
    }

    function test_IssueFromPool_OnlyIssuer() public {
        vm.prank(ada);
        vm.expectRevert(Netting.NotIssuer.selector);
        netting.issueFromPool(ada, musa, euint64.wrap(bytes32(uint256(1))), 0, 1);
    }

    // ---------------------------------------------------------------- issue

    function test_Issue_StoresProposedInvoice() public {
        uint64 due = uint64(block.timestamp) + DUE;
        (externalEuint64 h, bytes memory p) = enc(2_500e6, address(netting), ada);
        vm.expectEmit(true, true, true, true);
        emit Netting.InvoiceIssued(1, ada, musa, due, 0);
        vm.prank(ada);
        uint256 id = netting.issue(musa, h, p, due);

        assertEq(id, 1);
        assertEq(netting.invoiceCount(), 1);
        (address creditor, address debtor, uint64 dueDate, Netting.Status status, uint32 poolId) = netting.invoiceOf(id);
        assertEq(creditor, ada);
        assertEq(debtor, musa);
        assertEq(dueDate, due);
        assertEq(uint8(status), uint8(Netting.Status.Proposed));
        assertEq(poolId, 0);
        assertEq(original(id), 2_500e6);
        assertEq(outstanding(id), 2_500e6);
    }

    function test_Issue_IdsIncrease() public {
        assertEq(issueProposed(ada, musa, 1), 1);
        assertEq(issueProposed(musa, chidi, 2), 2);
        assertEq(issueProposed(chidi, ada, 3), 3);
    }

    function test_Issue_RevertsOnSelf() public {
        (externalEuint64 h, bytes memory p) = enc(1, address(netting), ada);
        vm.prank(ada);
        vm.expectRevert(Netting.SelfInvoice.selector);
        netting.issue(ada, h, p, 0);
    }

    function test_Issue_RevertsOnZeroDebtor() public {
        (externalEuint64 h, bytes memory p) = enc(1, address(netting), ada);
        vm.prank(ada);
        vm.expectRevert(Netting.ZeroAddress.selector);
        netting.issue(address(0), h, p, 0);
    }

    function test_Issue_RevertsOnProofForOtherUser() public {
        // The input was encrypted for musa, so ada cannot use it.
        (externalEuint64 h, bytes memory p) = enc(1, address(netting), musa);
        vm.prank(ada);
        vm.expectRevert();
        netting.issue(musa, h, p, 0);
    }

    function test_Issue_ZeroAmountAllowed() public {
        uint256 id = issueProposed(ada, musa, 0);
        assertEq(outstanding(id), 0);
    }

    function test_Issue_MaxAmount() public {
        uint256 id = issueProposed(ada, musa, type(uint64).max);
        assertEq(outstanding(id), type(uint64).max);
    }

    // ---------------------------------------------------------------- accept and reject

    function test_Accept_MakesActive() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.expectEmit(true, false, false, false);
        emit Netting.InvoiceAccepted(id);
        vm.prank(musa);
        netting.accept(id);
        assertEq(uint8(netting.statusOf(id)), uint8(Netting.Status.Active));
    }

    function test_Accept_OnlyDebtor() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotDebtor.selector, id));
        netting.accept(id);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotDebtor.selector, id));
        netting.accept(id);
    }

    function test_Accept_RevertsTwice() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Active));
        netting.accept(id);
    }

    function test_Accept_RevertsOnUnknown() public {
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownInvoice.selector, 42));
        netting.accept(42);
    }

    function test_Reject_MakesRejected() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.expectEmit(true, false, false, false);
        emit Netting.InvoiceRejected(id);
        vm.prank(musa);
        netting.reject(id);
        assertEq(uint8(netting.statusOf(id)), uint8(Netting.Status.Rejected));
    }

    function test_Reject_OnlyDebtor() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotDebtor.selector, id));
        netting.reject(id);
    }

    function test_Reject_RevertsOnActive() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Active));
        netting.reject(id);
    }

    function test_Rejected_CannotBeAccepted() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.prank(musa);
        netting.reject(id);
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Rejected));
        netting.accept(id);
    }

    // ---------------------------------------------------------------- close

    function test_Close_ByCreditor() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.expectEmit(true, false, false, false);
        emit Netting.InvoiceClosed(id);
        vm.prank(ada);
        netting.close(id);
        assertEq(uint8(netting.statusOf(id)), uint8(Netting.Status.Closed));
    }

    function test_Close_OnlyCreditor() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotCreditor.selector, id));
        netting.close(id);
    }

    function test_Close_RevertsOnProposed() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Proposed));
        netting.close(id);
    }

    function test_Close_RevertsTwice() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(ada);
        netting.close(id);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Closed));
        netting.close(id);
    }

    function test_Closed_CannotBePaid() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(ada);
        netting.close(id);
        (externalEuint64 h, bytes memory p) = enc(1, address(netting), musa);
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Closed));
        netting.pay(id, h, p);
    }

    // ---------------------------------------------------------------- consent

    function test_Peers_SetAndUnset() public {
        vm.expectEmit(true, true, false, true);
        emit Netting.PeerSet(ada, musa, true);
        vm.prank(ada);
        netting.setClearingPeers(one(musa), true);
        assertTrue(netting.trusts(ada, musa));
        assertFalse(netting.trusts(musa, ada)); // one-way
        vm.prank(ada);
        netting.setClearingPeers(one(musa), false);
        assertFalse(netting.trusts(ada, musa));
    }
}
