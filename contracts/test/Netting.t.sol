// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting, Side, SideInput} from "../src/Netting.sol";
import {euint64, euint128, externalEuint64, externalEuint128} from "encrypted-types/EncryptedTypes.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {Vm} from "forge-std/Vm.sol";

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

    function test_SetClearer_OwnerCanReplaceIt() public {
        netting.setClearer(bola, "new key");
        assertEq(netting.clearer(), bola);
        assertEq(netting.clearerKey(), "new key");
        vm.prank(ada);
        vm.expectRevert(Netting.NotOwner.selector);
        netting.setClearer(ada, "");
    }

    function test_IssueFromPool_OnlyIssuer() public {
        Side memory s;
        vm.prank(ada);
        vm.expectRevert(Netting.NotIssuer.selector);
        netting.issueFromPool(s, s, euint64.wrap(bytes32(uint256(1))), 0, 1);
    }

    // ---------------------------------------------------------------- issue

    function test_Issue_StoresProposedInvoice() public {
        (address me, address to) = (wal(ada, musa), wal(musa, ada));
        uint64 due = uint64(block.timestamp) + DUE;
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(2_500e6, ada, me, address(netting));
        vm.expectEmit(true, true, true, true);
        emit Netting.InvoiceIssued(1, me, to, due, 0);
        vm.prank(me);
        uint256 id = netting.issue(to, due, h, s, p);

        assertEq(id, 1);
        assertEq(netting.invoiceCount(), 1);
        Netting.Invoice memory inv = netting.invoiceOf(id);
        assertEq(inv.creditor.wallet, me);
        assertEq(inv.creditor.code, s.code);
        assertEq(inv.creditor.codeKey, s.codeKey);
        assertTrue(inv.creditor.clears);
        assertEq(inv.debtor.wallet, to);
        assertFalse(inv.debtor.clears); // the debtor decides when it accepts
        assertEq(inv.dueDate, due);
        assertEq(uint8(inv.status), uint8(Netting.Status.Proposed));
        assertEq(inv.poolId, 0);
        assertEq(original(id), 2_500e6);
        assertEq(outstanding(id), 2_500e6);
    }

    /// The point of it all: a stranger who reads everything the chain records about an invoice never
    /// meets a firm's own wallet, or the app wallet of its account.
    function test_Issue_NothingOnChainNamesTheFirms() public {
        openAccount(ada);
        openAccount(musa);
        vm.recordLogs();
        uint256 id = issueActive(ada, musa, 2_500e6);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes memory seen = abi.encode(netting.invoiceOf(id));
        for (uint256 i; i < logs.length; ++i) {
            seen = abi.encodePacked(seen, logs[i].topics, logs[i].data);
        }
        address[4] memory names = [ada, musa, app(ada), app(musa)];
        for (uint256 i; i < 4; ++i) {
            assertFalse(vm.contains(vm.toString(seen), _hex(abi.encodePacked(names[i]))), "a firm's wallet is on chain");
        }
        // the search itself works: the two wallets of this partnership are there
        assertTrue(vm.contains(vm.toString(seen), _hex(abi.encodePacked(wal(ada, musa)))));
    }

    /// Two invoices of one firm with two partners share no wallet, code or ciphertext.
    function test_Issue_TwoPartnersCannotBeLinked() public {
        Side memory a = netting.invoiceOf(issueActive(ada, musa, 1)).creditor;
        Side memory b = netting.invoiceOf(issueActive(ada, chidi, 1)).creditor;
        assertNotEq(a.wallet, b.wallet);
        assertNotEq(a.code, b.code);
        assertNotEq(a.codeKey, b.codeKey);
        assertNotEq(keccak256(abi.encode(a.number)), keccak256(abi.encode(b.number)));
    }

    function test_Issue_IdsIncrease() public {
        assertEq(issueProposed(ada, musa, 1), 1);
        assertEq(issueProposed(musa, chidi, 2), 2);
        assertEq(issueProposed(chidi, ada, 3), 3);
    }

    function test_Issue_RevertsOnSelf() public {
        address me = wal(ada, musa);
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(1, ada, me, address(netting));
        vm.prank(me);
        vm.expectRevert(Netting.SelfInvoice.selector);
        netting.issue(me, 0, h, s, p);
    }

    function test_Issue_RevertsOnZeroDebtor() public {
        address me = wal(ada, musa);
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(1, ada, me, address(netting));
        vm.prank(me);
        vm.expectRevert(Netting.ZeroAddress.selector);
        netting.issue(address(0), 0, h, s, p);
    }

    /// An encrypted number works only for the wallet it was made for. If a stranger could send a copy
    /// of ada's, it could take her side of a loop and wipe out what she is owed.
    function test_Issue_RevertsOnCopiedInput() public {
        (externalEuint64 h, SideInput memory s, bytes memory p) =
            encAmountSide(1, ada, wal(ada, musa), address(netting));
        vm.prank(outsider);
        vm.expectRevert();
        netting.issue(musa, 0, h, s, p);
    }

    /// The same after the fact: the stored ciphertext of a number is no use without a proof.
    function test_Accept_RevertsOnStoredNumber() public {
        uint256 victim = issueActive(ada, musa, 1);
        uint256 id = issueProposed(chidi, outsider, 1);
        SideInput memory s;
        s.number = externalEuint128.wrap(euint128.unwrap(netting.invoiceOf(victim).creditor.number));
        vm.prank(wal(outsider, chidi));
        vm.expectRevert();
        netting.accept(id, s, "");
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
        address me = wal(musa, ada);
        (SideInput memory s, bytes memory p) = encSide(musa, me, address(netting));
        vm.expectEmit(true, false, false, false);
        emit Netting.InvoiceAccepted(id);
        vm.prank(me);
        netting.accept(id, s, p);
        Netting.Invoice memory inv = netting.invoiceOf(id);
        assertEq(uint8(inv.status), uint8(Netting.Status.Active));
        assertEq(inv.debtor.wallet, me);
        assertEq(inv.debtor.code, s.code);
        assertEq(inv.debtor.codeKey, s.codeKey);
        assertTrue(inv.debtor.clears);
    }

    function test_Accept_OnlyDebtor() public {
        uint256 id = issueProposed(ada, musa, 10);
        address[3] memory others = [wal(ada, musa), outsider, musa]; // musa's own wallet is not on the invoice
        for (uint256 i; i < 3; ++i) {
            (SideInput memory s, bytes memory p) = encSide(musa, others[i], address(netting));
            vm.prank(others[i]);
            vm.expectRevert(abi.encodeWithSelector(Netting.NotDebtor.selector, id));
            netting.accept(id, s, p);
        }
    }

    function test_Accept_RevertsTwice() public {
        uint256 id = issueActive(ada, musa, 10);
        SideInput memory s;
        vm.prank(wal(musa, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Active));
        netting.accept(id, s, "");
    }

    function test_Accept_RevertsOnUnknown() public {
        SideInput memory s;
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownInvoice.selector, 42));
        netting.accept(42, s, "");
    }

    function test_Reject_MakesRejected() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.expectEmit(true, false, false, false);
        emit Netting.InvoiceRejected(id);
        vm.prank(wal(musa, ada));
        netting.reject(id);
        assertEq(uint8(statusOf(id)), uint8(Netting.Status.Rejected));
    }

    function test_Reject_OnlyDebtor() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.prank(wal(ada, musa));
        vm.expectRevert(abi.encodeWithSelector(Netting.NotDebtor.selector, id));
        netting.reject(id);
    }

    function test_Reject_RevertsOnActive() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(wal(musa, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Active));
        netting.reject(id);
    }

    function test_Rejected_CannotBeAccepted() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.prank(wal(musa, ada));
        netting.reject(id);
        SideInput memory s;
        vm.prank(wal(musa, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Rejected));
        netting.accept(id, s, "");
    }

    // ---------------------------------------------------------------- close

    function test_Close_ByCreditor() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.expectEmit(true, false, false, false);
        emit Netting.InvoiceClosed(id);
        vm.prank(wal(ada, musa));
        netting.close(id);
        assertEq(uint8(statusOf(id)), uint8(Netting.Status.Closed));
    }

    function test_Close_OnlyCreditor() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(wal(musa, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.NotCreditor.selector, id));
        netting.close(id);
    }

    function test_Close_RevertsOnProposed() public {
        uint256 id = issueProposed(ada, musa, 10);
        vm.prank(wal(ada, musa));
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Proposed));
        netting.close(id);
    }

    function test_Close_RevertsTwice() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(wal(ada, musa));
        netting.close(id);
        vm.prank(wal(ada, musa));
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id, Netting.Status.Closed));
        netting.close(id);
    }

    // ---------------------------------------------------------------- consent to clearing

    function test_SetClearing_EachSideDecidesForItself() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.expectEmit(true, true, false, true);
        emit Netting.ClearingSet(id, wal(ada, musa), false);
        setClearing(wal(ada, musa), id, false);
        assertFalse(netting.invoiceOf(id).creditor.clears);
        assertTrue(netting.invoiceOf(id).debtor.clears);
        setClearing(wal(ada, musa), id, true);
        setClearing(wal(musa, ada), id, false);
        assertTrue(netting.invoiceOf(id).creditor.clears);
        assertFalse(netting.invoiceOf(id).debtor.clears);
    }

    function test_SetClearing_OnlyParties() public {
        uint256 id = issueActive(ada, musa, 10);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotParty.selector, id));
        netting.setClearing(ids1(id), true);
    }

    // ---------------------------------------------------------------- helpers

    function _hex(bytes memory b) internal pure returns (string memory) {
        return vm.replace(vm.toString(b), "0x", "");
    }
}
